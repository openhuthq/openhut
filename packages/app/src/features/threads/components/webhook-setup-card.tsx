import { useContext, useState } from 'react'
import { ArrowUpRight01Icon, WebhookIcon } from '@hugeicons/core-free-icons'
import { useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { Button } from '@/components/ui/button'
import { isBrand, type BrandName } from '@/config/brand-icons'
import { CopyButton } from '@/components/copy-button'
import { LoadError } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { Loading } from '@/components/status'
import { I } from '@/components/ui/icon'
import { CardReply } from '@/features/threads/components/card'
import { useBot } from '@/db/bots'
import { webhookSetupQuery } from '@/features/threads/api/threads'
import { ChatCard, CardBody, CardFoot, CardHead } from '@/components/chat-card'
import { Md } from '@/components/markdown'

export const WebhookSetup = z.object({
  webhookId: z.string(),
  title: z.string(),
  steps: z.array(z.string()),
  openUrl: z.optional(z.string()),
})
export type WebhookSetup = z.infer<typeof WebhookSetup>

export const doneText = (card: WebhookSetup) => `Done: ${card.title}`

export function WebhookSetupCard({ botId, card, done }: { botId: string; card: WebhookSetup; done: boolean }) {
  const reply = useContext(CardReply)
  const [sent, setSent] = useState(false)
  const bot = useBot(botId)
  const enabled = bot.isSuccess && !bot.isPlaceholderData && bot.fetchStatus === 'idle' && !!bot.data?.canEdit
  const values = useQuery({ ...webhookSetupQuery({ botId, webhookId: card.webhookId }), enabled, staleTime: 0 })
  if (!enabled) return null
  const credentials = values.isSuccess && values.fetchStatus === 'idle' ? values.data : undefined
  const brand = brandOf(card.openUrl)
  const finished = done || sent
  return <ChatCard>
    <CardHead icon={brand ? <Glyph name={brand} size={18} /> : <I icon={WebhookIcon} size={18} />} tone={finished ? 'done' : 'needs'} title={card.title} status={finished ? 'Done' : 'Needs you'} />
    <CardBody>
      <LoadError of={values} />
      {!credentials && !values.error && <Loading />}
      {credentials && <div className="flex flex-col">
        <Value label="Address" shown={credentials.address} copy={credentials.address} />
        <Value label="Secret" shown={masked(credentials.secret)} copy={credentials.secret} />
      </div>}
      {card.steps.length > 0 && <Md compact text={card.steps.map((step, index) => `${index + 1}. ${step}`).join('\n')} />}
    </CardBody>
    <CardFoot>
      {!finished && <Button size="sm" disabled={!credentials || !reply} onClick={() => setSent(!!reply?.(doneText(card)))}>Done</Button>}
      {card.openUrl && <Button variant="secondary" size="sm" href={card.openUrl} target="_blank" rel="noreferrer">Open {brandWord(card.openUrl)}<I icon={ArrowUpRight01Icon} size={13} className="text-mute" /></Button>}
      {credentials && <CopyButton text={`${credentials.address}?secret=${encodeURIComponent(credentials.secret)}`} label="Copy as one link" variant="quiet" />}
    </CardFoot>
  </ChatCard>
}

function Value({ label, shown, copy }: { label: string; shown: string; copy: string }) {
  return <div className="flex min-h-8 min-w-0 items-center gap-4 text-caption">
    <span className="w-14 shrink-0 text-mute">{label}</span>
    <code title={shown} className="min-w-0 flex-1 truncate font-mono text-xs text-ink">{shown}</code>
    <CopyButton text={copy} name={`Copy ${label.toLowerCase()}`} variant="ghost" size="icon-sm" className="-mr-1.5" />
  </div>
}

const masked = (secret: string) => `${secret.slice(0, 6)}••••••••${secret.slice(-4)}`

const WORDS: Partial<Record<BrandName, string>> = { digitalocean: 'DigitalOcean', cloudflare: 'Cloudflare', github: 'GitHub' }

function brandOf(url: string | undefined): BrandName | undefined {
  const host = url && URL.canParse(url) ? new URL(url).hostname : ''
  return host.split('.').find(isBrand)
}

function brandWord(url: string): string {
  const brand = brandOf(url)
  return (brand && WORDS[brand]) ?? new URL(url).hostname
}
