import type { Config } from './config'
import { type ChatMessage, parseInput } from './input'
import { hashAddress, rateLimitAddress } from './ip'
import type { LimitReason, Reservation, ReserveResult } from './limits'
import { costMicros, type ModelEvent, type Usage, worstCaseMicros } from './model'
import { buildQuestion } from './prompt'
import { searchText } from './retrieve'

export type ErrorCode = LimitReason | 'invalid' | 'too_long' | 'forbidden' | 'not_found' | 'unavailable'

/** One line of the response body. */
export type ChatEvent =
  | { type: 'text'; text: string }
  | { type: 'done'; truncated: boolean }
  | { type: 'error'; code: ErrorCode }

export interface ChatRequest {
  method: string
  path: string
  headers: Record<string, string | undefined>
  body: string
}

export interface ChatDeps {
  reserve(ipHash: string, micros: number): Promise<ReserveResult>
  settle(reservation: Reservation, micros: number): Promise<void>
  retrieve(text: string): Promise<string[]>
  askModel(history: ChatMessage[], question: string): AsyncIterable<ModelEvent>
  log(entry: Record<string, unknown>): void
}

export interface Responder {
  /** Must be called once, before any `send`. */
  start(status: number): void
  send(event: ChatEvent): void
}

const STATUS: Record<ErrorCode, number> = {
  invalid: 400,
  too_long: 413,
  forbidden: 403,
  not_found: 404,
  ip_hour: 429,
  ip_day: 429,
  site_day: 429,
  budget: 429,
  busy: 503,
  unavailable: 503,
}

export async function handleChat(
  request: ChatRequest,
  config: Config,
  deps: ChatDeps,
  respond: Responder,
): Promise<void> {
  const refuse = (code: ErrorCode, details: Record<string, unknown> = {}) => {
    deps.log({ event: 'chat', outcome: code, ...details })
    respond.start(STATUS[code])
    respond.send({ type: 'error', code })
  }

  if (request.method !== 'POST' || request.path !== '/api/chat') return refuse('not_found')
  // Stops other websites from spending this site's budget through their visitors.
  if (!config.allowedOrigins.includes(request.headers.origin ?? '')) return refuse('forbidden')
  // Set by a CloudFront Function, which overwrites any value the visitor sends.
  const address = rateLimitAddress(request.headers['x-viewer-ip'] ?? '')
  if (!address) return refuse('forbidden')

  const input = parseInput(request.body)
  if (!input.ok) return refuse(input.reason)
  const { question, history } = input

  let reserved: ReserveResult
  try {
    reserved = await deps.reserve(hashAddress(address, config.ipSalt), worstCaseMicros(config, question, history))
  } catch (error) {
    return refuse('unavailable', { error: describe(error), stage: 'limits' })
  }
  if (!reserved.ok) return refuse(reserved.reason)
  const { reservation } = reserved

  let modelCalled = false
  let started = false
  let usage: Usage | undefined
  let stopReason: string | undefined
  let failure: unknown

  try {
    const extracts = await deps.retrieve(searchText(question, history))
    modelCalled = true
    for await (const event of deps.askModel(history, buildQuestion(question, extracts))) {
      if (event.type === 'end') {
        usage = event.usage
        stopReason = event.stopReason
        continue
      }
      if (!started) respond.start(200)
      started = true
      respond.send(event)
    }
    if (!started) failure = new Error(`The model returned no text (${stopReason})`)
  } catch (error) {
    failure = error
  }

  // If the model ran but didn't report usage, the full reservation stays.
  const micros = usage ? costMicros(config, usage) : modelCalled ? reservation.micros : 0
  if (micros !== reservation.micros) {
    try {
      await deps.settle(reservation, micros)
    } catch (error) {
      deps.log({ event: 'settle_failed', error: describe(error), reserved: reservation.micros, micros })
    }
  }

  deps.log({
    event: 'chat',
    outcome: failure ? 'unavailable' : 'answered',
    question,
    ...usage,
    micros,
    stopReason,
    ...(failure ? { error: describe(failure) } : {}),
  })

  if (!failure) return respond.send({ type: 'done', truncated: stopReason === 'max_tokens' })
  if (!started) respond.start(STATUS.unavailable)
  respond.send({ type: 'error', code: 'unavailable' })
}

function describe(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error)
}
