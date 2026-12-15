import type { ChatDeps, ChatEvent, ChatRequest } from '../src/chat'
import type { Config } from '../src/config'
import type { ModelEvent } from '../src/model'

export const config: Config = {
  tableName: 'limits',
  knowledgeBaseId: 'kb',
  modelId: 'au.anthropic.claude-haiku-5-5',
  inputPrice: 0.11,
  outputPrice: 0.55,
  monthlyCapMicros: 5_000_000,
  perIpHour: 10,
  perIpDay: 30,
  siteDay: 200,
  maxOutputTokens: 1024,
  ipSalt: 'salt',
  allowedOrigins: ['https://marciogh.com'],
}

export function request(overrides: Partial<ChatRequest> = {}, question = 'Where do you work?'): ChatRequest {
  return {
    method: 'POST',
    path: '/api/chat',
    headers: { origin: 'https://marciogh.com', 'x-viewer-ip': '203.0.113.7' },
    body: JSON.stringify({ messages: [{ role: 'user', content: question }] }),
    ...overrides,
  }
}

export function harness(overrides: Partial<ChatDeps> = {}, modelEvents?: ModelEvent[]) {
  const calls: string[] = []
  const settled: number[] = []
  const logs: Record<string, unknown>[] = []
  const events: ChatEvent[] = []
  const statuses: number[] = []

  const deps: ChatDeps = {
    reserve: async (_ipHash, micros) => {
      calls.push('reserve')
      return { ok: true, reservation: { month: '2026-12', micros } }
    },
    settle: async (_reservation, micros) => {
      settled.push(micros)
    },
    retrieve: async () => {
      calls.push('retrieve')
      return ['Works at Nettex']
    },
    async *askModel() {
      calls.push('model')
      yield* modelEvents ?? [
        { type: 'text', text: 'At ' },
        { type: 'text', text: 'Nettex.' },
        { type: 'end', usage: { inputTokens: 3000, outputTokens: 600 }, stopReason: 'end_turn' },
      ]
    },
    log: (entry) => void logs.push(entry),
    ...overrides,
  }
  const respond = {
    start: (status: number) => void statuses.push(status),
    send: (event: ChatEvent) => void events.push(event),
  }
  return { deps, respond, calls, settled, logs, events, statuses }
}
