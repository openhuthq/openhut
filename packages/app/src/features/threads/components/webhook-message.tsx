import * as z from 'zod/mini'
import { ArrowDown01Icon, ArrowUpRight01Icon, WebhookIcon } from '@hugeicons/core-free-icons'
import { summarizeWebhook, type WebhookSeverity } from '@openhut/common/webhooks/summary.ts'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { I } from '@/components/ui/icon'
import { PayloadButton } from '@/components/call-card'
import { ChatCard, CardBody, CardFoot, CardHead, FieldRow, Fields, type CardTone } from '@/components/chat-card'
import { Button } from '@/components/ui/button'

const WebhookSource = z.object({ source: z.object({ kind: z.literal('webhook'), id: z.string(), name: z.string() }), payload: z.optional(z.unknown()) })
type WebhookSource = z.infer<typeof WebhookSource>

export function webhookOf(metadata: unknown): WebhookSource | undefined {
  return z.safeParse(WebhookSource, metadata).data
}

export function CallText({ label, text }: { label?: string; text: string }) {
  const title = label || 'Message from another app'
  return <span className="flex flex-wrap items-baseline gap-x-2"><span>{title}</span><PayloadButton plain title={title} text={text} /></span>
}

function sizeOf(text: string): string {
  const bytes = new TextEncoder().encode(text).length
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`
}

export function WebhookMessage({ webhook, at }: { webhook: WebhookSource; at?: number }) {
  const summary = summarizeWebhook(webhook.payload)
  const json = typeof webhook.payload === 'string' ? webhook.payload : JSON.stringify(webhook.payload, null, 2)
  const time = at && new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return <Collapsible render={<ChatCard />}>
    <CardHead icon={<I icon={WebhookIcon} size={18} />} tone={summary.severity ? TONE[summary.severity] : 'info'} title={summary.title}
      status={[summary.severity && SEVERITY[summary.severity], webhook.source.name, time].filter(Boolean).join(' · ')} />
    {(summary.subtitle || summary.fields.length > 0) && <CardBody>
      {summary.subtitle && <span className="text-ink [overflow-wrap:anywhere]">{summary.subtitle}</span>}
      {summary.fields.length > 0 && <Fields>{summary.fields.map((field) => <FieldRow key={field.label} label={field.label}><span className="tabular-nums">{valueOf(field.value)}</span></FieldRow>)}</Fields>}
    </CardBody>}
    <CollapsibleContent><pre className="mx-4 mt-0 mb-4 max-h-[320px] overflow-auto rounded-lg bg-soft px-3 py-2.5 font-mono text-xs text-body">{json}</pre></CollapsibleContent>
    <CardFoot>
      {summary.link && <Button variant="secondary" size="sm" href={summary.link.url} target="_blank" rel="noreferrer">{summary.link.label}<I icon={ArrowUpRight01Icon} size={13} className="text-mute" /></Button>}
      <CollapsibleTrigger render={<Button variant="quiet" size="sm" />}>Payload · {sizeOf(json)}<I icon={ArrowDown01Icon} size={12} className="[transition:transform_.15s] in-data-panel-open:rotate-180" /></CollapsibleTrigger>
    </CardFoot>
  </Collapsible>
}

export function valueOf(value: string): string {
  if (!ISO.test(value) || Number.isNaN(Date.parse(value))) return value
  return new Date(value).toLocaleString('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/
const TONE: Record<WebhookSeverity, CardTone> = { critical: 'failed', warning: 'needs', info: 'info' }
const SEVERITY: Record<WebhookSeverity, string> = { critical: 'Critical', warning: 'Warning', info: 'Info' }
