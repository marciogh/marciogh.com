import type { ChatModelAdapter, ThreadMessage } from '@assistant-ui/react'

export const MAX_QUESTION_CHARS = 500
const MAX_BODY_BYTES = 16 * 1024

type ChatEvent =
  | { type: 'text'; text: string }
  | { type: 'done'; truncated: boolean }
  | { type: 'error'; code: string }

const UNAVAILABLE = 'The chat isn’t available right now. Please try again in a minute.'

const MESSAGES: Record<string, string> = {
  ip_hour: 'You’ve reached the limit of questions for this hour. Please come back a little later.',
  ip_day: 'You’ve reached the limit of questions for today. Please come back tomorrow.',
  site_day: 'This chat has answered all the questions it can today. Please come back tomorrow.',
  budget: 'This chat has used its budget for the month. It starts again on the 1st. Until then, find me on LinkedIn.',
  busy: 'Several people are asking at once. Please try again in a few seconds.',
  too_long: `That question is too long. Please keep it under ${MAX_QUESTION_CHARS} characters.`,
}
const SLOW_DOWN = 'That’s a lot of questions in a short time. Please wait five minutes and try again.'

export const chatAdapter: ChatModelAdapter = {
  async *run({ messages, abortSignal }) {
    const body = buildBody(messages)
    let response: Response
    try {
      response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          // CloudFront can't sign the request to Lambda without this.
          'x-amz-content-sha256': await sha256(body),
        },
        body,
        signal: abortSignal,
      })
    } catch (error) {
      if (abortSignal.aborted) return
      throw new Error('You seem to be offline. Check your connection and try again.', { cause: error })
    }

    const isOurs = response.headers.get('content-type')?.includes('application/x-ndjson')
    if (!isOurs || !response.body) {
      // The firewall answers with its own page: 403 means too many requests.
      throw new Error(response.status === 403 || response.status === 429 ? SLOW_DOWN : UNAVAILABLE)
    }

    let text = ''
    let finished = false
    try {
      for await (const event of readEvents(response.body)) {
        if (event.type === 'error') throw new ChatError(MESSAGES[event.code] ?? UNAVAILABLE)
        if (event.type === 'text') {
          text += event.text
          yield { content: [{ type: 'text', text }] }
        }
        if (event.type === 'done') {
          finished = true
          if (event.truncated) yield { status: { type: 'incomplete', reason: 'length' } }
        }
      }
    } catch (error) {
      if (abortSignal.aborted) return
      throw error instanceof ChatError ? error : new ChatError(UNAVAILABLE, { cause: error })
    }
    if (!finished && !abortSignal.aborted) throw new ChatError('The answer was interrupted. Please try again.')
  },
}

class ChatError extends Error {}

/** Sends recent messages only. The server trims them again before the model sees them. */
function buildBody(messages: readonly ThreadMessage[]): string {
  let recent = messages.slice(-7).map(({ role, content }) => ({
    role,
    content: content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n').slice(0, 2000),
  }))
  for (;;) {
    const body = JSON.stringify({ messages: recent })
    if (recent.length <= 1 || new TextEncoder().encode(body).length <= MAX_BODY_BYTES) return body
    recent = recent.slice(1)
  }
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function* readEvents(body: ReadableStream<Uint8Array<ArrayBuffer>>): AsyncGenerator<ChatEvent> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      buffer += value
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) if (line) yield JSON.parse(line) as ChatEvent
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}
