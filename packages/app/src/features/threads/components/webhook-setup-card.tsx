import { useContext, useState } from 'react'
import { ArrowUpRight01Icon, CheckmarkCircle02Icon, WebhookIcon } from '@hugeicons/core-free-icons'
import { useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { Button, buttonVariants } from '@/components/ui/button'
import { isBrand, type BrandName } from '@/components/brand-icons'
import { CopyButton } from '@/components/copy-button'
import { ErrorNote } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { I, Loading } from '@/components/kit'
import { CardReply } from '@/features/threads/components/card'
import { useAgent } from '@/lib/queries/agents'
import { webhookSetupQuery } from '@/features/threads/api/threads'
import { CARD_BUTTON, CARD_SECONDARY, CARD_SHELL, CardBody, CardFoot, CardHead } from '@/components/chat-card'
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

export function WebhookSetupCard({ agentId, card, done }: { agentId: string; card: WebhookSetup; done: boolean }) {
  const reply = useContext(CardReply)
  const [sent, setSent] = useState(false)
  const agent = useAgent(agentId)
  const enabled = agent.isSuccess && !agent.isPlaceholderData && agent.fetchStatus === 'idle' && agent.data.canEdit
  const values = useQuery({ ...webhookSetupQuery({ agentId, webhookId: card.webhookId }), enabled, staleTime: 0 })
  if (!enabled) return null
  const credentials = values.isSuccess && values.fetchStatus === 'idle' ? values.data : undefined
  const brand = brandOf(card.openUrl)
  const finished = done || sent
  return <div className={CARD_SHELL}>
    <CardHead icon={brand ? <Glyph name={brand} size={20} /> : <I icon={WebhookIcon} size={17} />} tone={finished ? 'done' : 'needs'} title={card.title} status={finished ? 'Done' : 'Needs you'} />
    <CardBody>
      <ErrorNote message={values.error?.message} />
      {!credentials && !values.error && <Loading />}
      {credentials && <div className="flex flex-col">
        <Value label="Address" shown={credentials.address} copy={credentials.address} action="Copy" />
        <Value label="Secret" shown={`${credentials.secret.slice(0, 6)}••••••••${credentials.secret.slice(-4)}`} copy={credentials.secret} action="Copy secret" />
      </div>}
      {card.steps.length > 0 && <Md compact text={card.steps.map((step, index) => `${index + 1}. ${step}`).join('\n')} />}
    </CardBody>
    <CardFoot>
      {card.openUrl && <a href={card.openUrl} target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: 'ghost' }), CARD_BUTTON, CARD_SECONDARY)}>Open {brandWord(card.openUrl)}<I icon={ArrowUpRight01Icon} size={13} className="text-mute" /></a>}
      {finished
        ? <span className="inline-flex h-8 items-center gap-1.5 text-[13px] font-medium text-ink"><I icon={CheckmarkCircle02Icon} size={16} className="animate-[pop_.45s_cubic-bezier(.2,.8,.2,1)] text-tone-green" />Done</span>
        : <Button type="button" disabled={!credentials || !reply} onClick={() => setSent(!!reply?.(doneText(card)))} className={CARD_BUTTON}>Done</Button>}
    </CardFoot>
  </div>
}

function Value({ label, shown, copy, action }: { label: string; shown: string; copy: string; action: string }) {
  return <div className="flex min-h-8 min-w-0 items-center gap-2 text-[13px] phone:flex-wrap phone:gap-y-1 phone:py-1">
    <span className="w-16 shrink-0 text-mute">{label}</span>
    <code className="min-w-0 flex-1 truncate font-mono text-xs text-ink phone:basis-full phone:whitespace-normal phone:[overflow-wrap:anywhere]">{shown}</code>
    <CopyButton text={copy} label={action} variant="ghost" className="phone:-ml-2.5" />
  </div>
}

const WORDS: Partial<Record<BrandName, string>> = { digitalocean: 'DigitalOcean', cloudflare: 'Cloudflare', github: 'GitHub' }

function brandOf(url: string | undefined): BrandName | undefined {
  const host = url && URL.canParse(url) ? new URL(url).hostname : ''
  return host.split('.').find(isBrand)
}

function brandWord(url: string): string {
  const brand = brandOf(url)
  return (brand && WORDS[brand]) ?? new URL(url).hostname
}
