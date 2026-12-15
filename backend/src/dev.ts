// Local server with a fake model, so working on the site costs nothing.
import { createServer } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'
import { handleChat } from './chat'
import type { Config } from './config'
import type { LimitReason } from './limits'

const PORT = 8787

const config: Config = {
  tableName: 'local',
  knowledgeBaseId: 'local',
  modelId: 'fake',
  inputPrice: 0.11,
  outputPrice: 0.55,
  monthlyCapMicros: 5_000_000,
  perIpHour: 10,
  perIpDay: 30,
  siteDay: 200,
  maxOutputTokens: 1024,
  ipSalt: 'local',
  allowedOrigins: ['http://localhost:5173', 'http://localhost:4173'],
}

const ANSWER = `This is a **fake answer** from the local server, so no model was called.

- It streams word by word, like the real one
- It includes a list and a [link](https://github.com/marciogh)

Ask \`/ip_hour\`, \`/site_day\`, \`/budget\` or \`/fail\` to see the error messages.`

const REFUSALS: LimitReason[] = ['ip_hour', 'ip_day', 'site_day', 'budget', 'busy']
let refusal: LimitReason | undefined

createServer(async (req, res) => {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const body = Buffer.concat(chunks).toString()
  refusal = REFUSALS.find((reason) => body.includes(`"/${reason}"`))

  await handleChat(
    {
      method: req.method ?? '',
      path: req.url ?? '',
      headers: { origin: req.headers.origin, 'x-viewer-ip': '127.0.0.1' },
      body,
    },
    config,
    {
      reserve: async (_ipHash, micros) =>
        refusal ? { ok: false, reason: refusal } : { ok: true, reservation: { month: 'local', micros } },
      settle: async () => {},
      retrieve: async () => ['Local extract'],
      async *askModel(_history, question) {
        await sleep(600)
        for (const word of ANSWER.split(/(?<=\s)/)) {
          await sleep(30)
          yield { type: 'text', text: word }
          if (question.includes('/fail')) throw new Error('Fake failure')
        }
        yield { type: 'end', usage: { inputTokens: 3000, outputTokens: 80 }, stopReason: 'end_turn' }
      },
      log: (entry) => console.log(entry),
    },
    {
      start: (status) => void res.writeHead(status, { 'content-type': 'application/x-ndjson' }),
      send: (event) => void res.write(`${JSON.stringify(event)}\n`),
    },
  )
  res.end()
}).listen(PORT, () => console.log(`Fake chat API on http://localhost:${PORT}`))
