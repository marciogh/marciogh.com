import { type BedrockAgentRuntimeClient, RetrieveCommand } from '@aws-sdk/client-bedrock-agent-runtime'
import type { ChatMessage } from './input'
import { MAX_CONTEXT_BYTES } from './prompt'

const RESULTS = 16

/** Adds the previous question, so "and before that?" still finds something. */
export function searchText(question: string, history: ChatMessage[]): string {
  const previous = history.findLast((message) => message.role === 'user')
  return previous ? `${previous.content.slice(0, 500)}\n${question}` : question
}

export async function retrieve(
  client: BedrockAgentRuntimeClient,
  knowledgeBaseId: string,
  text: string,
): Promise<string[]> {
  const response = await client.send(
    new RetrieveCommand({
      knowledgeBaseId,
      retrievalQuery: { text },
      retrievalConfiguration: { vectorSearchConfiguration: { numberOfResults: RESULTS } },
    }),
  )
  return fitContext((response.retrievalResults ?? []).map((result) => result.content?.text ?? ''))
}

/** Drops the weakest extracts once the size used for the cost estimate is reached. */
export function fitContext(extracts: string[]): string[] {
  const kept: string[] = []
  let bytes = 0
  for (const extract of extracts) {
    if (!extract) continue
    bytes += Buffer.byteLength(extract)
    if (bytes > MAX_CONTEXT_BYTES) break
    kept.push(extract)
  }
  return kept
}
