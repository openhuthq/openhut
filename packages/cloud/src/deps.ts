import { boat, type Boat } from './boat.ts'
import { config } from './config.ts'
import { install, type Install } from './install.ts'
import { openrouter, type OpenRouter } from './keys.ts'

async function post(text: string): Promise<void> {
  if (!config.opsWebhook) return void console.warn(`[alert] ${text}`)
  await fetch(config.opsWebhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: `[${config.env}] ${text}` }), signal: AbortSignal.timeout(10_000) })
    .catch((error: unknown) => console.error('ops webhook failed', error))
}

export const deps: { boat: Boat; openrouter: OpenRouter; install: Install; now: () => Date; alert: (text: string) => Promise<void> } = {
  boat, openrouter, install, now: () => new Date(), alert: post,
}
