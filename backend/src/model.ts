import { type BedrockRuntimeClient, ConverseStreamCommand, type Message } from '@aws-sdk/client-bedrock-runtime'
import type { Config } from './config'
import { type ChatMessage, MAX_QUESTION_CHARS } from './input'
import { MAX_CONTEXT_BYTES, SYSTEM_PROMPT } from './prompt'

export interface Usage {
  inputTokens: number
  outputTokens: number
}

export type ModelEvent = { type: 'text'; text: string } | { type: 'end'; usage?: Usage; stopReason?: string }

export async function* askModel(
  client: BedrockRuntimeClient,
  config: Pick<Config, 'modelId' | 'maxOutputTokens'>,
  history: ChatMessage[],
  question: string,
): AsyncGenerator<ModelEvent> {
  const messages: Message[] = [...history, { role: 'user' as const, content: question }].map(
    ({ role, content }) => ({ role, content: [{ text: content }] }),
  )

  const response = await client.send(
    new ConverseStreamCommand({
      modelId: config.modelId,
      system: [{ text: SYSTEM_PROMPT }],
      messages,
      inferenceConfig: { maxTokens: config.maxOutputTokens },
      // Thinking is billed as output, and these answers need little of it.
      ...(config.modelId.includes('anthropic.') && {
        additionalModelRequestFields: { output_config: { effort: 'low' } },
      }),
      ...(config.modelId.startsWith('openai.') && {
        additionalModelRequestFields: { reasoning_effort: 'low' },
      }),
    }),
  )

  let usage: Usage | undefined
  let stopReason: string | undefined
  for await (const event of response.stream ?? []) {
    // Reasoning arrives as a different delta type and is deliberately not forwarded.
    const text = event.contentBlockDelta?.delta?.text
    if (text) yield { type: 'text', text }
    if (event.messageStop) stopReason = event.messageStop.stopReason
    if (event.metadata?.usage) {
      usage = {
        inputTokens: event.metadata.usage.inputTokens ?? 0,
        outputTokens: event.metadata.usage.outputTokens ?? 0,
      }
    }
    const failure =
      event.internalServerException ??
      event.modelStreamErrorException ??
      event.serviceUnavailableException ??
      event.throttlingException ??
      event.validationException
    if (failure) throw failure
  }
  yield { type: 'end', usage, stopReason }
}

type Prices = Pick<Config, 'inputPrice' | 'outputPrice'>

/** Covers the embedding and vector search for one question. */
const SEARCH_MICROS = 10

export function costMicros(prices: Prices, usage: Usage): number {
  return Math.ceil(usage.inputTokens * prices.inputPrice + usage.outputTokens * prices.outputPrice) + SEARCH_MICROS
}

/** The most one request can cost. Two bytes per token is well above real usage. */
export function worstCaseMicros(
  config: Prices & Pick<Config, 'maxOutputTokens'>,
  question: string,
  history: ChatMessage[],
): number {
  const historyBytes = history.reduce((total, message) => total + Buffer.byteLength(message.content), 0)
  const bytes =
    Buffer.byteLength(SYSTEM_PROMPT) +
    MAX_CONTEXT_BYTES +
    historyBytes +
    Math.max(Buffer.byteLength(question), MAX_QUESTION_CHARS) +
    500 // tags and separators around the extracts
  return costMicros(config, { inputTokens: Math.ceil(bytes / 2), outputTokens: config.maxOutputTokens })
}
