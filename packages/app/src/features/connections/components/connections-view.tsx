import { useState } from 'react'
import { PlusSignIcon } from '@hugeicons/core-free-icons'
import { AccessFailures } from './access-failures'
import { AppSearch } from './add-app'
import { PHONE, useMedia } from '@/lib/media'
import { accountNote } from '../presentation.ts'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/error-note'
import { I } from '@/components/ui/icon'
import { Glyph } from '@/components/glyph'
import { useConnections } from '@/db/connections'
import { appRows, INTEGRATIONS, integration, type AppRow, type Integration } from '@/config/catalog'
import { ConnectSheet, useQuickConnect } from '@/features/connections/components/connect-sheets'
import { ConnectionSheet } from '@/features/connections/components/manage-sheets'
import { useMe } from '@/db/people'
import { Row, Rows, SettingsSkeleton } from '@/components/rows'
import { StatusBadge } from '@/components/status-badge'
import { Redirect, usePath, useSearch } from '@/lib/router'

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
  if (!connections.data) return connections.error ? <ErrorNote message={connections.error.message} /> : <div className="flex flex-col gap-4">{phone && <AppSearch value="" onChange={() => undefined} />}<SettingsSkeleton rows={Array(phone ? 12 : 8).fill({ title: 'App name', ...!phone && { note: 'What this app is for', action: 'button' } })} /></div>
  const rows = appRows({ items: INTEGRATIONS, connections: connections.data })
  return <div className="flex flex-col gap-4">
    <ErrorNote message={quick.error ?? returned} />
    <AccessFailures />
    {phone ? <PhoneApps rows={rows} /> : <Rows>{rows.map((row) => <Row key={row.key} icon={<Glyph name={row.brand} size={20} />} title={row.title} note={row.note} href={row.href ?? (row.item && `/connections/new/${row.item.name}`)}>
      {row.connection ? <StatusBadge status={row.connection.status} /> : row.item && <ConnectAction item={row.item} quick={quick} />}
    </Row>)}</Rows>}
  </div>
}

function PhoneApps({ rows }: { rows: AppRow[] }) {
  const [query, setQuery] = useState('')
  const found = rows.filter(({ title, note }) => `${title} ${note ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()))
  const connected = found.filter(({ connection }) => connection)
  const others = found.filter(({ connection }) => !connection)
  return <>
    <AppSearch value={query} onChange={setQuery} />
    {connected.length > 0 && <Rows>{connected.map((row) => <PhoneApp key={row.key} row={row} />)}</Rows>}
    {others.length > 0 && <Rows>{others.map((row) => <PhoneApp key={row.key} row={row} />)}</Rows>}
    {!found.length && <p className="m-0 py-6 text-center text-base text-mute">No app matches “{query.trim()}”.</p>}
  </>
}

function PhoneApp({ row }: { row: AppRow }) {
  const note = row.connection && accountNote(row)
  const href = row.href ?? (row.item && `/connections/new/${row.item.name}`)
  return <a href={href} data-app-path={href} className="grid min-h-13 grid-cols-[24px_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-4 py-3 wrap-anywhere [&>svg]:mt-0.5 text-ink no-underline active:bg-hover">
      <Glyph name={row.brand} size={20} />
      <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="font-medium">{row.title}</span>
        {row.connection ? <StatusBadge status={row.connection.status} /> : <><span className="sr-only">Connect</span><I icon={PlusSignIcon} size={18} className="text-mute" /></>}
      </span>
      {note && <span className="col-start-2 text-[14px] text-mute">{note}</span>}
    </a>
}

function ConnectAction({ item, quick }: { item: Integration; quick: ReturnType<typeof useQuickConnect> }) {
  if (quick.direct(item)) return <Button tint size="sm" variant="ghost" disabled={quick.pending} onClick={(event) => { event.preventDefault(); event.stopPropagation(); quick.connect(item) }}>Connect</Button>
  return <span className="text-caption font-medium phone:text-[16px] phone:font-normal phone:text-action">Connect</span>
}
