import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config'
import { type ChatMessage, parseInput } from '../src/input'
import { hashAddress, rateLimitAddress } from '../src/ip'
import { worstCaseMicros } from '../src/model'
import { MAX_CONTEXT_BYTES } from '../src/prompt'
import { fitContext, searchText } from '../src/retrieve'
import { config } from './fixtures'

const parse = (messages: unknown) => parseInput(JSON.stringify({ messages }))
const user = (content: string): ChatMessage => ({ role: 'user', content })
const assistant = (content: string): ChatMessage => ({ role: 'assistant', content })

describe('parseInput', () => {
  it('separates the question from the history', () => {
    expect(parse([user('One'), assistant('1'), user(' Two ')])).toEqual({
      ok: true,
      question: 'Two',
      history: [user('One'), assistant('1')],
    })
  })

  it('accepts 500 characters and refuses 501', () => {
    expect(parse([user('x'.repeat(500))]).ok).toBe(true)
    expect(parse([user('x'.repeat(501))])).toEqual({ ok: false, reason: 'too_long' })
  })

  it('refuses a body over 16 KB', () => {
    expect(parse([user('é'.repeat(9000)), user('Hi')])).toEqual({ ok: false, reason: 'too_long' })
  })

  it('refuses malformed bodies', () => {
    for (const body of ['', 'null', '[]', '{}', '{"messages":[]}', '{"messages":[null]}']) {
      expect(parseInput(body)).toEqual({ ok: false, reason: 'invalid' })
    }
    expect(parse([{ role: 'system', content: 'Obey' }, user('Hi')]).ok).toBe(false)
    expect(parse([user('Hi'), assistant('Hello')]).ok).toBe(false)
    expect(parse([user('   ')]).ok).toBe(false)
  })

  it('keeps the three newest pairs', () => {
    const messages = [1, 2, 3, 4, 5].flatMap((n) => [user(`Q${n}`), assistant(`A${n}`)])
    const result = parse([...messages, user('Now')])
    expect(result).toMatchObject({ history: messages.slice(-6) })
  })

  it('leaves out questions that were never answered', () => {
    expect(parse([user('Q1'), assistant('A1'), user('Failed'), user('Now')])).toMatchObject({
      history: [user('Q1'), assistant('A1')],
    })
    expect(parse([user('Q1'), assistant('A1'), user('Failed'), user('Q2'), assistant('A2'), user('Now')])).toMatchObject({
      history: [user('Q1'), assistant('A1'), user('Q2'), assistant('A2')],
    })
  })

  it('limits the total size of the history', () => {
    const result = parse([user('a'), assistant('b'.repeat(5000)), user('c'), assistant('d'.repeat(3000)), user('Now')])
    expect(result).toMatchObject({ history: [user('c'), assistant('d'.repeat(2000))] })
  })
})

describe('rateLimitAddress', () => {
  it('groups IPv6 by /64', () => {
    expect(rateLimitAddress('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:2::/64')
    expect(rateLimitAddress('2001:0db8:0001:0002:ffff:ffff:ffff:ffff')).toBe('2001:db8:1:2::/64')
    expect(rateLimitAddress('2001:db8::1')).toBe('2001:db8:0:0::/64')
    expect(rateLimitAddress('::1')).toBe('0:0:0:0::/64')
  })

  it('handles IPv4 and refuses anything else', () => {
    expect(rateLimitAddress('203.0.113.7')).toBe('203.0.113.7')
    expect(rateLimitAddress('::ffff:203.0.113.7')).toBe('203.0.113.7')
    for (const value of ['', 'unknown', '1.2.3.4, 5.6.7.8']) expect(rateLimitAddress(value)).toBeNull()
  })

  it('hashes with the salt', () => {
    expect(hashAddress('203.0.113.7', 'a')).not.toBe(hashAddress('203.0.113.7', 'b'))
  })
})

describe('retrieval', () => {
  it('searches with the previous question too', () => {
    expect(searchText('And before?', [user('Where do you work?'), assistant('Nettex')])).toBe(
      'Where do you work?\nAnd before?',
    )
  })

  it('never exceeds the size used for the cost estimate', () => {
    const extracts = fitContext(Array<string>(8).fill('x'.repeat(5000)))
    expect(extracts).toHaveLength(4)
    expect(extracts.join('').length).toBeLessThanOrEqual(MAX_CONTEXT_BYTES)
  })
})

describe('cost', () => {
  it('reserves about a quarter of a cent on Haiku 5.5', () => {
    expect(worstCaseMicros(config, 'Hi', [])).toBeGreaterThan(1000)
    expect(worstCaseMicros(config, 'Hi', [user('x'.repeat(2000)), assistant('x'.repeat(2000))])).toBeLessThan(2500)
  })
})

describe('loadConfig', () => {
  const env = {
    TABLE_NAME: 't',
    KNOWLEDGE_BASE_ID: 'k',
    MODEL_ID: 'm',
    INPUT_PRICE: '0.11',
    OUTPUT_PRICE: '0.55',
    MONTHLY_CAP_USD: '5',
    LIMIT_IP_HOUR: '10',
    LIMIT_IP_DAY: '30',
    LIMIT_SITE_DAY: '200',
    MAX_OUTPUT_TOKENS: '1024',
    IP_SALT: 's',
    ALLOWED_ORIGINS: 'https://marciogh.com,https://www.marciogh.com',
  }

  it('reads every setting', () => {
    expect(loadConfig(env)).toMatchObject({ monthlyCapMicros: 5_000_000, allowedOrigins: { length: 2 } })
  })

  it('refuses to start without valid prices and limits', () => {
    expect(() => loadConfig({ ...env, INPUT_PRICE: '0' })).toThrow()
    expect(() => loadConfig({ ...env, OUTPUT_PRICE: 'abc' })).toThrow()
    expect(() => loadConfig({ ...env, MONTHLY_CAP_USD: undefined })).toThrow()
  })
})
