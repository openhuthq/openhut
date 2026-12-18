import * as z from 'zod/mini'
import type { CardSpec } from '@openhut/common/cards/card.ts'
import { asks } from '../../core/asks.ts'
import { publicAddress } from '../platform/address.ts'
import { db } from '../platform/db.ts'

type Part = { type: string; data?: unknown }
export type ReplyCard = { card: CardSpec; askId?: string }

const Ids = z.array(z.string())
const ArtifactPart = z.object({ id: z.string(), title: z.string() })
const AskedPart = z.array(z.object({ agentId: z.string(), threadId: z.string(), question: z.string() }))
const SetupPart = z.object({ webhookId: z.string(), title: z.string(), steps: z.optional(z.array(z.string())) })
const NotifiedPart = z.array(z.object({ place: z.object({ chat_name: z.optional(z.string()), platform: z.string() }) }))

export async function replyCards({ parts, agentId, threadId }: { parts: Part[]; agentId: string; threadId: string }): Promise<ReplyCard[]> {
  const out: ReplyCard[] = []
  for (const part of parts) {
    if (part.type === 'data-asks') for (const each of await asks.cards(z.safeParse(Ids, part.data).data ?? [])) out.push({ card: each.card, askId: each.id })
    const artifact = part.type === 'data-artifact' ? z.safeParse(ArtifactPart, part.data).data : undefined
    if (artifact) out.push({ card: linkCard({ title: artifact.title, subtitle: 'Artifact', label: 'Open', url: `${threadUrl({ agentId, threadId })}/a/${encodeURIComponent(artifact.id)}` }) })
    for (const asked of part.type === 'data-asked' ? z.safeParse(AskedPart, part.data).data ?? [] : []) {
      const helper = await db.selectFrom('agent').select('name').where('id', '=', asked.agentId).executeTakeFirst()
      out.push({ card: linkCard({ title: `${helper?.name ?? 'A teammate'} answered`, subtitle: asked.question.slice(0, 300), label: 'Open the thread', url: threadUrl({ agentId: asked.agentId, threadId: asked.threadId }) }) })
    }
    const setup = part.type === 'data-webhook-setup' ? z.safeParse(SetupPart, part.data).data : undefined
    if (setup) out.push({ card: linkCard({ title: setup.title, subtitle: 'Webhook ready. The address and secret are in OpenHut.', label: 'Open webhooks', url: `${publicAddress()}/agents/${encodeURIComponent(agentId)}/webhooks` }) })
  }
  return out
}

export function notesOf(parts: Part[]): string[] {
  return parts.flatMap((part) => (part.type === 'data-notified' ? z.safeParse(NotifiedPart, part.data).data ?? [] : [])
    .map(({ place }) => `Posted in ${place.chat_name ? `#${place.chat_name.replace(/^#/, '')}` : place.platform}`))
}

function linkCard({ title, subtitle, label, url }: { title: string; subtitle: string; label: string; url: string }): CardSpec {
  return {
    root: 'card',
    elements: {
      card: { type: 'Card', props: { title: title.slice(0, 150), subtitle: subtitle.slice(0, 300) }, children: ['actions'] },
      actions: { type: 'Actions', props: {}, children: ['open'] },
      open: { type: 'LinkButton', props: { label, url } },
    },
  }
}

function threadUrl({ agentId, threadId }: { agentId: string; threadId: string }): string {
  const agent = `${publicAddress()}/agents/${encodeURIComponent(agentId)}`
  return threadId === agentId ? agent : `${agent}/threads/${encodeURIComponent(threadId)}`
}
