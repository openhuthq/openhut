import * as z from 'zod'
import { APP_PLATFORM } from '../../core/plugin.ts'
import { inboxService } from './inbox-service.ts'
import { Origin } from './routines.ts'

const KEPT_MS = 60 * 60_000
const shown = new Map<string, { at: number; card: SetupCard }>()

type SetupCard = { webhookId: string; title: string; steps: string[]; openUrl?: string }

export const SetupInput = z.object({
  title: z.string().trim().min(1).max(120).describe('What they\'re setting up: "Send DigitalOcean alerts to Database Police".'),
  steps: z.array(z.string().trim().min(1).max(300)).min(1).max(12).describe('Each step in plain words. Don\'t put the address or secret in them.'),
  openUrl: z.url({ protocol: /^https$/ }).max(500).optional().describe('The page in the other service where they start, if you know it.'),
})

export async function showWebhookSetup({ agentId, origin, webhookId, setup: { title, steps, openUrl } }: { agentId: string; origin: unknown; webhookId: string; setup: z.infer<typeof SetupInput> }): Promise<string> {
  const hook = await inboxService.ownWebhook({ agentId, id: webhookId })
  if (Origin.safeParse(origin).data?.platform === APP_PLATFORM) {
    shown.set(agentId, { at: Date.now(), card: { webhookId: hook.id, title, steps, ...openUrl && { openUrl } } })
    return 'The setup card is in the chat, with the address and the secret. Don\'t repeat them; add anything else in a line or two.'
  }
  return [`Send this as it is:`, '', title, ...steps.map((step, index) => `${index + 1}. ${step}`), ...openUrl ? [`Start here: ${openUrl}`] : [], `Address: ${hook.address}`, 'Secret: copy it from OpenHut, on the webhook\'s page.'].join('\n')
}

export function setupCard({ agentId, since }: { agentId: string; since: Date }): { type: 'data-webhook-setup'; data: SetupCard } | undefined {
  const held = shown.get(agentId)
  if (!held || Date.now() - held.at > KEPT_MS || held.at < since.getTime()) return undefined
  shown.delete(agentId)
  return { type: 'data-webhook-setup', data: held.card }
}

