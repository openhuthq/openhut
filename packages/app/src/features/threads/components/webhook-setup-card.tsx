import { useContext, useState } from 'react'
import { ArrowUpRight01Icon, CheckmarkCircle02Icon, WebhookIcon } from '@hugeicons/core-free-icons'
import { useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { Button } from '@/components/ui/button'
import { isBrand, type BrandName } from '@/config/brand-icons'
import { CopyButton } from '@/components/copy-button'
import { ErrorNote } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { Loading } from '@/components/status'
import { I } from '@/components/ui/icon'
import { CardReply } from '@/features/threads/components/card'
import { useBot } from '@/db/bots'
import { webhookSetupQuery } from '@/features/threads/api/threads'
import { ChatCard, CardBody, CardFoot, CardHead } from '@/components/chat-card'
import { Md } from '@/components/markdown'
import { cn } from '@/lib/utils'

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
    <CardHead icon={brand ? <Glyph name={brand} size={20} /> : <I icon={WebhookIcon} size={17} />} tone={finished ? 'done' : 'needs'} title={card.title} status={finished ? 'Done' : 'Needs you'} />
    <CardBody>
      <ErrorNote message={values.error?.message} />
      {!credentials && !values.error && <Loading />}
      {credentials && <div className="flex flex-col">
        <Value label="Address" shown={credentials.address} copy={credentials.address} action="Copy" />
        <Value label="Secret" shown={masked(credentials.secret)} copy={credentials.secret} action="Copy secret" />
        <Value label="Address with secret" shown={`${credentials.address}?secret=${masked(credentials.secret)}`} copy={`${credentials.address}?secret=${encodeURIComponent(credentials.secret)}`} action="Copy" />
      </div>}
      {card.steps.length > 0 && <Md compact text={card.steps.map((step, index) => `${index + 1}. ${step}`).join('\n')} />}
    </CardBody>
    <CardFoot>
      {card.openUrl && <Button variant="secondary" size="xs" href={card.openUrl} target="_blank" rel="noreferrer">Open {brandWord(card.openUrl)}<I icon={ArrowUpRight01Icon} size={13} className="text-mute" /></Button>}
      {finished
        ? <span className="inline-flex h-8 items-center gap-1.5 text-caption font-medium text-ink"><I icon={CheckmarkCircle02Icon} size={16} className="animate-pop text-tone-green" />Done</span>
        : <Button size="xs" disabled={!credentials || !reply} onClick={() => setSent(!!reply?.(doneText(card)))}>Done</Button>}
    </CardFoot>
  </ChatCard>
}

function Value({ label, shown, copy, action }: { label: string; shown: string; copy: string; action: string }) {
  return <div className="flex min-h-8 min-w-0 items-center gap-2 text-caption phone:flex-wrap phone:gap-y-1 phone:py-1">
    <span className="w-16 shrink-0 text-mute phone:w-auto">{label}</span>
    <code className="min-w-0 flex-1 truncate font-mono text-xs text-ink phone:basis-full phone:whitespace-normal phone:[overflow-wrap:anywhere]">{shown}</code>
    <CopyButton text={copy} label={action} variant="ghost" className="phone:-ml-2.5" />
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
