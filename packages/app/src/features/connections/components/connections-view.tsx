import { AccessFailures } from './access-failures'
import { PHONE, useMedia } from '@/lib/media'
import { accountNote } from '../presentation.ts'
import { Button, buttonVariants } from '@/components/ui/button'
import { ErrorNote } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { useConnections } from '@/lib/queries/connections'
import { appRows, INTEGRATIONS, integration, type AppRow, type Integration } from '@/config/catalog'
import { ConnectSheet, useQuickConnect } from '@/features/connections/components/connect-sheets'
import { ConnectionSheet } from '@/features/connections/components/manage-sheets'
import { useMe } from '@/lib/queries/people'
import { PILL, Row, Rows, SettingsSkeleton, TINT } from '@/components/kit'
import { StatusBadge } from '@/components/status-badge'
import { Redirect, usePath, useSearch } from '@/lib/router'
import { cn } from '@/lib/utils'

export function AppsSheet() {
  const me = useMe()
  const path = usePath()
  const connected = new URLSearchParams(useSearch()).has('connected')
  const apps = <Redirect to="/connections" />
  let segments: string[]
  try { segments = path.replace(/\/$/, '').split('/').slice(2).map(decodeURIComponent) } catch { return apps }
  const [id, kind] = segments
  if (!id || !me.data) return apps
  if (id === 'new') {
    const item = segments.length === 2 && integration(kind)
    return item ? <ConnectSheet key={item.name} me={me.data} item={item} /> : apps
  }
  return segments.length === 1 ? <ConnectionSheet key={id} connectionId={id} connected={connected} /> : apps
}

export function AppsSettings() {
  const phone = useMedia(PHONE)
  const connections = useConnections()
  const quick = useQuickConnect()
  const returned = new URLSearchParams(useSearch()).get('error') ?? undefined
  if (!connections.data) return connections.error ? <ErrorNote message={connections.error.message} /> : <SettingsSkeleton count={7} />
  const rows = appRows({ items: INTEGRATIONS, connections: connections.data })
  return <div className="flex flex-col gap-4">
    <ErrorNote message={quick.error ?? returned} />
    <AccessFailures />
    <Rows>{rows.map((row) => phone ? <PhoneApp key={row.key} row={row} /> : <Row key={row.key} icon={<Glyph name={row.brand} size={20} />} title={row.title} note={row.note} href={row.href ?? (row.item && `/connections/new/${row.item.name}`)}>
      {row.connection ? <StatusBadge status={row.connection.status} /> : row.item && <ConnectAction item={row.item} quick={quick} />}
    </Row>)}</Rows>
  </div>
}

function PhoneApp({ row }: { row: AppRow }) {
  const note = accountNote(row)
  const href = row.href ?? (row.item && `/connections/new/${row.item.name}`)
  return <a href={href} data-app-path={href} className="grid min-h-14 grid-cols-[24px_minmax(0,1fr)] items-start gap-x-3 gap-y-1 px-4 py-3 wrap-anywhere [&>svg]:mt-0.5 text-ink no-underline active:bg-hover">
      <Glyph name={row.brand} size={20} />
      <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="font-medium">{row.title}</span>
        {row.connection ? <StatusBadge status={row.connection.status} /> : <span className="text-action">Connect</span>}
      </span>
      {note && <span className="col-start-2 text-[14px] text-mute">{note}</span>}
    </a>
}

function ConnectAction({ item, quick }: { item: Integration; quick: ReturnType<typeof useQuickConnect> }) {
  if (quick.direct(item)) return <Button type="button" variant="ghost" className={cn(PILL, TINT)} disabled={quick.pending} onClick={(event) => { event.preventDefault(); event.stopPropagation(); quick.connect(item) }}>Connect</Button>
  return <span className={cn(buttonVariants({ variant: 'ghost' }), PILL, TINT)}>Connect</span>
}
