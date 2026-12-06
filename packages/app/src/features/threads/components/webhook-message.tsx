import * as z from 'zod/mini'
import { ArrowDown01Icon, ArrowUpRight01Icon, WebhookIcon } from '@hugeicons/core-free-icons'
import { summarizeWebhook, type WebhookSeverity } from '@openhut/common/webhooks/summary.ts'
import { buttonVariants } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { I } from '@/components/kit'
import { cn } from '@/lib/utils'
import { PayloadButton } from '@/components/call-card'
import { CARD_BUTTON, CARD_SECONDARY, CARD_SHELL, CardBody, CardFoot, CardHead, FieldRow, Fields, type CardTone } from '@/components/chat-card'

export const WebhookSource = z.object({ source: z.object({ kind: z.literal('webhook'), id: z.string(), name: z.string() }), payload: z.optional(z.unknown()) })
export type WebhookSource = z.infer<typeof WebhookSource>

export function webhookOf(metadata: unknown): WebhookSource | undefined {
  return z.safeParse(WebhookSource, metadata).data
}

export function CallText({ label, text }: { label?: string; text: string }) {
  return <span className="flex flex-wrap items-baseline gap-x-2"><span>{label || 'Webhook call'}</span><PayloadButton title={`${label || 'Webhook call'} payload`} text={text} /></span>
}

export function sizeOf(text: string): string {
  const bytes = new TextEncoder().encode(text).length
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`
}

export function WebhookMessage({ webhook, at }: { webhook: WebhookSource; at?: string }) {
  const summary = summarizeWebhook(webhook.payload)
  const json = typeof webhook.payload === 'string' ? webhook.payload : JSON.stringify(webhook.payload, null, 2)
  const time = at && new Date(at).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', hour12: false })
  return <Collapsible className={CARD_SHELL}>
    <CardHead icon={<I icon={WebhookIcon} size={17} />} tone={summary.severity ? TONE[summary.severity] : 'info'} title={summary.title}
      status={[summary.severity && SEVERITY[summary.severity], webhook.source.name, time].filter(Boolean).join(' · ')} />
    {(summary.subtitle || summary.fields.length > 0) && <CardBody>
      {summary.subtitle && <span className="text-[13.5px] text-body [overflow-wrap:anywhere]">{summary.subtitle}</span>}
      {summary.fields.length > 0 && <Fields>{summary.fields.map((field) => <FieldRow key={field.label} label={field.label}><span className="tabular-nums">{valueOf(field.value)}</span></FieldRow>)}</Fields>}
    </CardBody>}
    <CollapsibleContent><pre className="m-0 max-h-[320px] overflow-auto border-t border-hair bg-[color-mix(in_oklch,var(--card),var(--ink)_2.5%)] px-3.5 py-3 font-mono text-[12px]/[1.55] text-body">{json}</pre></CollapsibleContent>
    <CardFoot quiet={<CollapsibleTrigger className="group/payload inline-flex cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent p-0 text-[13px] text-mute hover:text-ink">
      Payload · {sizeOf(json)}<I icon={ArrowDown01Icon} size={12} className="[transition:transform_.15s] group-data-panel-open/payload:rotate-180" />
    </CollapsibleTrigger>}>
      {summary.link && <a href={summary.link.url} target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: 'ghost' }), CARD_BUTTON, CARD_SECONDARY)}>{summary.link.label}<I icon={ArrowUpRight01Icon} size={13} className="text-mute" /></a>}
    </CardFoot>
  </Collapsible>
}

export function valueOf(value: string): string {
  if (!ISO.test(value) || Number.isNaN(Date.parse(value))) return value
  return new Date(value).toLocaleString('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/
const TONE: Record<WebhookSeverity, CardTone> = { critical: 'failed', warning: 'needs', info: 'info' }
const SEVERITY: Record<WebhookSeverity, string> = { critical: 'Critical', warning: 'Warning', info: 'Info' }
