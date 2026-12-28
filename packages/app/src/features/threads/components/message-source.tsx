import { Clock01Icon, Plug01Icon, WebhookIcon } from '@hugeicons/core-free-icons'
import { PlaceIcon } from '@/components/place-icon'
import { I } from '@/components/ui/icon'
import type { messageSource } from '@/features/threads/message-source'

type Source = NonNullable<ReturnType<typeof messageSource>>

export function SourceLine({ source, at, title }: { source: Source; at?: string | number; title?: string }) {
  const { kind, name, url } = source
  const icon = kind === 'Routine' ? Clock01Icon : kind === 'Webhook' ? WebhookIcon : kind === 'MCP' ? Plug01Icon : undefined
  const fallback = kind === 'Webhook' ? 'Another app' : kind
  const primary = name !== title && name !== 'Webhook' ? name : fallback
  const time = at && new Date(at)
  return <span className="flex min-h-6 min-w-0 items-center gap-2 text-caption text-mute">
    <span className="grid w-7 shrink-0 place-items-center">
      {icon ? <I icon={icon} size={19} className={kind === 'Routine' ? 'text-hue-violet' : kind === 'Webhook' ? 'text-hue-teal' : 'text-body'} /> : <PlaceIcon platform={kind.toLowerCase()} size={18} />}
    </span>
    {url ? <a href={url} target="_blank" rel="noreferrer" className="truncate font-medium text-ink hover:underline">{primary}</a>
      : <span className="truncate text-sm font-medium text-ink">{primary}</span>}
    {kind !== primary && kind !== 'Webhook' && <span className="shrink-0">· {kind}</span>}
    {time && Number.isFinite(time.getTime()) && <time className="shrink-0 text-xs" dateTime={time.toISOString()} title={time.toLocaleString()}>{time.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>}
  </span>
}
