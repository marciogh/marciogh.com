import { BedrockAgentClient, StartIngestionJobCommand } from '@aws-sdk/client-bedrock-agent'

const client = new BedrockAgentClient({})

/**
 * Runs after files change in the documents folder. If a sync is already running
 * this throws, and SQS tries again later, so the newest files are never missed.
 */
export async function handler(): Promise<void> {
  const response = await client.send(
    new StartIngestionJobCommand({
      knowledgeBaseId: process.env.KNOWLEDGE_BASE_ID,
      dataSourceId: process.env.DATA_SOURCE_ID,
    }),
  )
  console.log(JSON.stringify({ event: 'sync_started', job: response.ingestionJob?.ingestionJobId }))
}
