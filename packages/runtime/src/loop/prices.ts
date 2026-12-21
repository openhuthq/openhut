import type { Tokens } from './usage.ts'

type Price = { input: number; output: number; cacheRead: number; cacheWrite: number }
export type ModelTokens = Omit<Tokens, 'cached' | 'total'> & { model: string; cacheRead: number; cacheWrite: number }

const PER = 1_000_000
let list: Promise<Map<string, Price>> | undefined

export async function listCost(used: ModelTokens[]): Promise<number | null> {
  list ??= load()
  const prices = await list
  let total = 0
  for (const { model, input, output, cacheRead, cacheWrite } of used) {
    if (!input && !output && !cacheRead && !cacheWrite) continue
    const price = prices.get(model)
    if (!price) return null
    total += (input * price.input + output * price.output + cacheRead * price.cacheRead + cacheWrite * price.cacheWrite) / PER
  }
  return Number(total.toFixed(6))
}

async function load(): Promise<Map<string, Price>> {
  const [anthropic, openai, codex, google, openrouter] = await Promise.all([
    import('@earendil-works/pi-ai/providers/anthropic'),
    import('@earendil-works/pi-ai/providers/openai'),
    import('@earendil-works/pi-ai/providers/openai-codex'),
    import('@earendil-works/pi-ai/providers/google'),
    import('@earendil-works/pi-ai/providers/openrouter'),
  ])
  const prices = new Map<string, Price>()
  for (const provider of [anthropic.anthropicProvider(), openai.openaiProvider(), codex.openaiCodexProvider(), google.googleProvider(), openrouter.openrouterProvider()]) {
    for (const { id, cost } of provider.getModels()) if (!prices.has(id) && (cost.input || cost.output || id.endsWith(':free'))) prices.set(id, cost)
  }
  return prices
}
