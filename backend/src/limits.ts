import { TransactionCanceledException } from '@aws-sdk/client-dynamodb'
import { type DynamoDBDocumentClient, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import type { Config } from './config'

export type LimitReason = 'budget' | 'site_day' | 'ip_day' | 'ip_hour' | 'busy'

export interface Reservation {
  month: string
  micros: number
}

export type ReserveResult = { ok: true; reservation: Reservation } | { ok: false; reason: LimitReason }

type LimitConfig = Pick<Config, 'tableName' | 'monthlyCapMicros' | 'perIpHour' | 'perIpDay' | 'siteDay'>

const HOUR = 3600
const DAY = 24 * HOUR
const ATTEMPTS = 5

/**
 * Counts the request and reserves its worst-case cost in one transaction, so
 * parallel requests can't slip past a limit together. Any DynamoDB error is
 * thrown, and the caller must then refuse the request.
 */
export async function reserve(
  db: DynamoDBDocumentClient,
  config: LimitConfig,
  ipHash: string,
  micros: number,
  now: Date = new Date(),
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<ReserveResult> {
  // Also covers a cap of 0, which switches the chat off.
  if (micros > config.monthlyCapMicros) return { ok: false, reason: 'budget' }

  const iso = now.toISOString()
  const month = iso.slice(0, 7)
  const day = iso.slice(0, 10)
  const hour = iso.slice(0, 13)
  const seconds = Math.floor(now.getTime() / 1000)

  const count = (pk: string, max: number, ttl: number) => ({
    Update: {
      TableName: config.tableName,
      Key: { pk },
      UpdateExpression: 'ADD used :one SET expires = :expires',
      ConditionExpression: ':max > :zero AND (attribute_not_exists(used) OR used < :max)',
      ExpressionAttributeValues: { ':one': 1, ':zero': 0, ':max': max, ':expires': seconds + ttl },
    },
  })

  // The order of these items matches the order of `reasons`.
  const reasons: LimitReason[] = ['budget', 'site_day', 'ip_day', 'ip_hour']
  const items = [
    {
      Update: {
        TableName: config.tableName,
        Key: { pk: spendKey(month) },
        UpdateExpression: 'ADD micros :micros',
        ConditionExpression: 'attribute_not_exists(micros) OR micros <= :room',
        ExpressionAttributeValues: { ':micros': micros, ':room': config.monthlyCapMicros - micros },
      },
    },
    count(`site#${day}`, config.siteDay, 2 * DAY),
    count(`ip#${ipHash}#${day}`, config.perIpDay, 2 * DAY),
    count(`ip#${ipHash}#${hour}`, config.perIpHour, 2 * HOUR),
  ]

  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      await db.send(new TransactWriteCommand({ TransactItems: items }))
      return { ok: true, reservation: { month, micros } }
    } catch (error) {
      if (!(error instanceof TransactionCanceledException)) throw error
      const codes = (error.CancellationReasons ?? []).map((reason) => reason.Code)
      const failed = codes.indexOf('ConditionalCheckFailed')
      if (failed >= 0) return { ok: false, reason: reasons[failed] ?? 'busy' }
      // Two visitors updated the site-wide counters at the same moment.
      if (!codes.includes('TransactionConflict')) throw error
      if (attempt < ATTEMPTS) await wait(Math.random() * 50 * 2 ** attempt)
    }
  }
  return { ok: false, reason: 'busy' }
}

/** Replaces the reserved amount with the real cost. */
export async function settle(
  db: DynamoDBDocumentClient,
  config: Pick<Config, 'tableName'>,
  reservation: Reservation,
  actualMicros: number,
): Promise<void> {
  await db.send(
    new UpdateCommand({
      TableName: config.tableName,
      Key: { pk: spendKey(reservation.month) },
      UpdateExpression: 'ADD micros :difference',
      ExpressionAttributeValues: { ':difference': actualMicros - reservation.micros },
    }),
  )
}

function spendKey(month: string): string {
  return `spend#${month}`
}
