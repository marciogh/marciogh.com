export interface Config {
  tableName: string
  knowledgeBaseId: string
  modelId: string
  /** US dollars per million tokens, which is the same as micro-dollars per token. */
  inputPrice: number
  outputPrice: number
  monthlyCapMicros: number
  perIpHour: number
  perIpDay: number
  siteDay: number
  maxOutputTokens: number
  ipSalt: string
  allowedOrigins: string[]
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const text = (name: string): string => {
    const value = env[name]
    if (!value) throw new Error(`Missing environment variable ${name}`)
    return value
  }
  const number = (name: string): number => {
    const value = Number(text(name))
    if (!Number.isFinite(value) || value < 0) throw new Error(`Invalid number in ${name}`)
    return value
  }
  // A price of zero would turn the spending cap off without anyone noticing.
  const price = (name: string): number => {
    const value = number(name)
    if (value === 0) throw new Error(`${name} must be above zero`)
    return value
  }

  return {
    tableName: text('TABLE_NAME'),
    knowledgeBaseId: text('KNOWLEDGE_BASE_ID'),
    modelId: text('MODEL_ID'),
    inputPrice: price('INPUT_PRICE'),
    outputPrice: price('OUTPUT_PRICE'),
    monthlyCapMicros: Math.floor(number('MONTHLY_CAP_USD') * 1_000_000),
    perIpHour: number('LIMIT_IP_HOUR'),
    perIpDay: number('LIMIT_IP_DAY'),
    siteDay: number('LIMIT_SITE_DAY'),
    maxOutputTokens: number('MAX_OUTPUT_TOKENS'),
    ipSalt: text('IP_SALT'),
    allowedOrigins: text('ALLOWED_ORIGINS').split(','),
  }
}
