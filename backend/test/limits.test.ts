// Runs against DynamoDB Local, because the limits depend on how DynamoDB
// evaluates conditions and transactions. See the README for how to start it.
import { CreateTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb'
import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { reserve, settle } from '../src/limits'

const endpoint = process.env.DYNAMODB_ENDPOINT

describe.skipIf(!endpoint)('limits', () => {
  const client = new DynamoDBClient({
    endpoint,
    region: 'local',
    credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
  })
  const db = DynamoDBDocumentClient.from(client)
  const now = new Date('2026-12-16T09:30:00Z')
  const open = { monthlyCapMicros: 5_000_000, perIpHour: 1000, perIpDay: 1000, siteDay: 1000 }
  let tableName: string

  beforeEach(async () => {
    tableName = randomUUID()
    await client.send(
      new CreateTableCommand({
        TableName: tableName,
        BillingMode: 'PAY_PER_REQUEST',
        AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }],
        KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }],
      }),
    )
  })

  const read = async (pk: string) => (await db.send(new GetCommand({ TableName: tableName, Key: { pk } }))).Item
  const spent = async (month = '2026-12') => (await read(`spend#${month}`))?.micros
  const ask = (limits: Partial<typeof open> = {}, ip = 'a', micros = 1000, at = now) =>
    reserve(db, { tableName, ...open, ...limits }, ip, micros, at)

  it('allows the 10th question in an hour and refuses the 11th', async () => {
    for (let i = 0; i < 10; i++) expect((await ask({ perIpHour: 10 })).ok).toBe(true)
    expect(await ask({ perIpHour: 10 })).toEqual({ ok: false, reason: 'ip_hour' })
    expect((await ask({ perIpHour: 10 }, 'b')).ok).toBe(true)
    expect((await ask({ perIpHour: 10 }, 'a', 1000, new Date('2026-12-16T10:00:00Z'))).ok).toBe(true)
  })

  it('applies the daily limits', async () => {
    await ask()
    expect(await ask({ perIpDay: 1 })).toEqual({ ok: false, reason: 'ip_day' })
    expect(await ask({ siteDay: 1 }, 'b')).toEqual({ ok: false, reason: 'site_day' })
    expect((await ask({ siteDay: 1 }, 'b', 1000, new Date('2026-12-17T00:00:00Z'))).ok).toBe(true)
  })

  it('counts nothing when a request is refused', async () => {
    await ask()
    await ask({ perIpHour: 1 })
    expect(await spent()).toBe(1000)
    expect((await read('site#2026-12-16'))?.used).toBe(1)
  })

  it('spends up to the cap exactly, and starts again next month', async () => {
    const limits = { monthlyCapMicros: 3000 }
    for (let i = 0; i < 3; i++) expect((await ask(limits)).ok).toBe(true)
    expect(await ask(limits)).toEqual({ ok: false, reason: 'budget' })
    expect(await spent()).toBe(3000)
    expect((await ask(limits, 'a', 1000, new Date('2027-01-01T00:00:00Z'))).ok).toBe(true)
  })

  it('refuses everything when the cap is zero or below one request', async () => {
    expect(await ask({ monthlyCapMicros: 0 })).toEqual({ ok: false, reason: 'budget' })
    expect(await ask({ monthlyCapMicros: 999 })).toEqual({ ok: false, reason: 'budget' })
    expect(await spent()).toBeUndefined()
  })

  it('treats a limit of zero as closed', async () => {
    expect(await ask({ siteDay: 0 })).toEqual({ ok: false, reason: 'site_day' })
  })

  it('never passes the cap with parallel requests', async () => {
    const results = await Promise.all(Array.from({ length: 40 }, (_, i) => ask({ monthlyCapMicros: 10_000 }, `ip${i}`)))
    const accepted = results.filter((result) => result.ok).length
    expect(accepted).toBeLessThanOrEqual(10)
    expect(await spent()).toBe(accepted * 1000)
  })

  it('replaces the reservation with the real cost, in the month it was made', async () => {
    const lastMoment = new Date('2026-12-31T23:59:59Z')
    const result = await ask({}, 'a', 1500, lastMoment)
    if (!result.ok) throw new Error(result.reason)
    await settle(db, { tableName }, result.reservation, 660)
    expect(await spent('2026-12')).toBe(660)
    expect(await spent('2027-01')).toBeUndefined()
  })

  it('expires the counters but keeps the monthly spend', async () => {
    await ask()
    const seconds = now.getTime() / 1000
    expect((await read('ip#a#2026-12-16T09'))?.expires).toBe(seconds + 2 * 3600)
    expect((await read('site#2026-12-16'))?.expires).toBe(seconds + 2 * 86400)
    expect((await read('spend#2026-12'))?.expires).toBeUndefined()
  })

  it('throws when DynamoDB fails, so the caller refuses the request', async () => {
    await expect(reserve(db, { tableName: 'missing', ...open }, 'a', 1000, now)).rejects.toThrow()
  })
})
