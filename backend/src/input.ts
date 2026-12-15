export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export const MAX_BODY_BYTES = 16 * 1024
export const MAX_QUESTION_CHARS = 500
const MAX_HISTORY_MESSAGES = 6
const MAX_HISTORY_CHARS = 4000
const MAX_HISTORY_MESSAGE_CHARS = 2000

export type ParsedInput =
  | { ok: true; question: string; history: ChatMessage[] }
  | { ok: false; reason: 'invalid' | 'too_long' }

/**
 * Reads the request body. The browser sends the history, so visitors can write
 * anything in it, including fake answers. It only ever costs a bounded amount.
 */
export function parseInput(body: string): ParsedInput {
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) return { ok: false, reason: 'too_long' }

  let data: unknown
  try {
    data = JSON.parse(body)
  } catch {
    return { ok: false, reason: 'invalid' }
  }

  const raw = (data as { messages?: unknown } | null)?.messages
  if (!Array.isArray(raw) || !raw.every(isMessage)) return { ok: false, reason: 'invalid' }

  const messages = raw
    .map(({ role, content }) => ({ role, content: content.trim() }))
    .filter((message) => message.content !== '')
  const last = messages.pop()
  if (last?.role !== 'user') return { ok: false, reason: 'invalid' }
  if (last.content.length > MAX_QUESTION_CHARS) return { ok: false, reason: 'too_long' }

  return { ok: true, question: last.content, history: trimHistory(messages) }
}

function isMessage(value: unknown): value is ChatMessage {
  const message = value as Partial<ChatMessage> | null
  return (
    typeof message === 'object' &&
    (message?.role === 'user' || message?.role === 'assistant') &&
    typeof message.content === 'string'
  )
}

/** Keeps the newest complete question-and-answer pairs that fit. */
function trimHistory(messages: ChatMessage[]): ChatMessage[] {
  const history: ChatMessage[] = []
  let chars = 0

  for (let i = messages.length - 1; i > 0; i--) {
    const answer = messages[i]
    const question = messages[i - 1]
    // A question without an answer is one that failed, so leave it out.
    if (answer?.role !== 'assistant' || question?.role !== 'user') continue

    const pair = [question, answer].map(({ role, content }) => ({
      role,
      content: content.slice(0, MAX_HISTORY_MESSAGE_CHARS),
    }))
    chars += pair.reduce((total, message) => total + message.content.length, 0)
    if (chars > MAX_HISTORY_CHARS || history.length + 2 > MAX_HISTORY_MESSAGES) break
    history.unshift(...pair)
    i--
  }
  return history
}
