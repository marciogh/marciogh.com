import { describe, expect, it } from 'vitest'
import { handleChat } from '../src/chat'
import { costMicros, worstCaseMicros } from '../src/model'
import { config, harness, request } from './fixtures'

const reserved = worstCaseMicros(config, 'Where do you work?', [])

describe('handleChat', () => {
  it('streams an answer and settles the real cost', async () => {
    const h = harness()
    await handleChat(request(), config, h.deps, h.respond)

    expect(h.statuses).toEqual([200])
    expect(h.events).toEqual([
      { type: 'text', text: 'At ' },
      { type: 'text', text: 'Nettex.' },
      { type: 'done', truncated: false },
    ])
    expect(h.settled).toEqual([costMicros(config, { inputTokens: 3000, outputTokens: 600 })])
  })

  it('says when the answer was cut off', async () => {
    const h = harness({}, [
      { type: 'text', text: 'Long' },
      { type: 'end', usage: { inputTokens: 1, outputTokens: 1024 }, stopReason: 'max_tokens' },
    ])
    await handleChat(request(), config, h.deps, h.respond)
    expect(h.events.at(-1)).toEqual({ type: 'done', truncated: true })
  })

  it.each(['budget', 'site_day', 'ip_day', 'ip_hour'] as const)('never calls Bedrock when refused for %s', async (reason) => {
    const h = harness({ reserve: async () => ({ ok: false, reason }) })
    await handleChat(request(), config, h.deps, h.respond)
    expect(h.calls).toEqual([])
    expect(h.statuses).toEqual([429])
    expect(h.events).toEqual([{ type: 'error', code: reason }])
  })

  it('refuses the request when the limits cannot be checked', async () => {
    const h = harness({
      reserve: async () => {
        throw new Error('DynamoDB is down')
      },
    })
    await handleChat(request(), config, h.deps, h.respond)
    expect(h.calls).toEqual([])
    expect(h.statuses).toEqual([503])
  })

  it('releases the reservation when the model was never called', async () => {
    const h = harness({
      retrieve: async () => {
        throw new Error('No knowledge base')
      },
    })
    await handleChat(request(), config, h.deps, h.respond)
    expect(h.calls).toEqual(['reserve'])
    expect(h.settled).toEqual([0])
    expect(h.statuses).toEqual([503])
  })

  it('keeps the full reservation when the model fails without reporting usage', async () => {
    const h = harness({
      async *askModel() {
        yield { type: 'text', text: 'At ' }
        throw new Error('Connection lost')
      },
    })
    await handleChat(request(), config, h.deps, h.respond)
    expect(h.settled).toEqual([])
    expect(h.statuses).toEqual([200])
    expect(h.events.at(-1)).toEqual({ type: 'error', code: 'unavailable' })
  })

  it('charges for an empty answer and reports an error', async () => {
    const h = harness({}, [{ type: 'end', usage: { inputTokens: 100, outputTokens: 5 }, stopReason: 'refusal' }])
    await handleChat(request(), config, h.deps, h.respond)
    expect(h.settled).toEqual([costMicros(config, { inputTokens: 100, outputTokens: 5 })])
    expect(h.statuses).toEqual([503])
  })

  it('still answers when settling fails', async () => {
    const h = harness({
      settle: async () => {
        throw new Error('Timeout')
      },
    })
    await handleChat(request(), config, h.deps, h.respond)
    expect(h.events.at(-1)).toEqual({ type: 'done', truncated: false })
    expect(h.logs[0]).toMatchObject({ event: 'settle_failed', reserved })
  })

  it('refuses other websites, missing addresses, other paths and bad bodies before counting', async () => {
    const cases = [
      [request({ headers: { origin: 'https://evil.example', 'x-viewer-ip': '203.0.113.7' } }), 403],
      [request({ headers: { origin: 'https://marciogh.com' } }), 403],
      [request({ path: '/api/other' }), 404],
      [request({ method: 'GET' }), 404],
      [request({ body: 'nope' }), 400],
      [request({}, 'x'.repeat(501)), 413],
    ] as const
    for (const [input, status] of cases) {
      const h = harness()
      await handleChat(input, config, h.deps, h.respond)
      expect(h.statuses).toEqual([status])
      expect(h.calls).toEqual([])
    }
  })

  it('logs the question and cost, but never the address or the answer', async () => {
    const h = harness()
    await handleChat(request(), config, h.deps, h.respond)
    expect(h.logs).toHaveLength(1)
    expect(h.logs[0]).toMatchObject({ question: 'Where do you work?', inputTokens: 3000 })
    expect(JSON.stringify(h.logs)).not.toMatch(/203\.0\.113\.7|Nettex\./)
  })
})
