import { BedrockAgentRuntimeClient } from '@aws-sdk/client-bedrock-agent-runtime'
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import type { LambdaFunctionURLEvent } from 'aws-lambda'
import { handleChat } from './chat'
import { loadConfig } from './config'
import { reserve, settle } from './limits'
import { askModel } from './model'
import { retrieve } from './retrieve'

const config = loadConfig(process.env)
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}))
// A retry here could subtract twice and undercount. A failed attempt only overcounts.
const dbOnce = DynamoDBDocumentClient.from(new DynamoDBClient({ maxAttempts: 1 }))
const search = new BedrockAgentRuntimeClient({})
// A retried model call could be billed twice against one reservation.
const bedrock = new BedrockRuntimeClient({ maxAttempts: 1 })

export const handler = awslambda.streamifyResponse<LambdaFunctionURLEvent>(async (event, responseStream) => {
  let stream = responseStream
  await handleChat(
    {
      method: event.requestContext.http.method,
      path: event.rawPath,
      headers: event.headers,
      body: event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString() : (event.body ?? ''),
    },
    config,
    {
      reserve: (ipHash, micros) => reserve(db, config, ipHash, micros),
      settle: (reservation, micros) => settle(dbOnce, config, reservation, micros),
      retrieve: (text) => retrieve(search, config.knowledgeBaseId, text),
      askModel: (history, question) => askModel(bedrock, config, history, question),
      log: (entry) => console.log(JSON.stringify(entry)),
    },
    {
      start: (statusCode) => {
        stream = awslambda.HttpResponseStream.from(responseStream, {
          statusCode,
          headers: { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' },
        })
      },
      send: (line) => void stream.write(`${JSON.stringify(line)}\n`),
    },
  )
  stream.end()
})
