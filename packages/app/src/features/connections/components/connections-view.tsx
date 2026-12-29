import { useState } from 'react'
import { PlusSignIcon } from '@hugeicons/core-free-icons'
import { AccessFailures } from './access-failures'
import { ConnectionSearch, Missed } from './add-connection'
import { PHONE, useMedia } from '@/lib/media'
import { accountNote } from '../presentation.ts'
import { Button } from '@/components/ui/button'
import { ErrorNote, LoadError } from '@/components/error-note'
import { I } from '@/components/ui/icon'
import { Glyph } from '@/components/glyph'
import { useConnections } from '@/db/connections'
import { connectionRows, INTEGRATIONS, integration, searchConnections, type ConnectionItem, type Integration } from '@/config/catalog'
import { ConnectSheet, useQuickConnect } from '@/features/connections/components/connect-sheets'
import { ConnectionSheet } from '@/features/connections/components/manage-sheets'
import { useMe } from '@/db/people'
import { Row, Rows, SettingsSkeleton } from '@/components/rows'
import { StatusBadge } from '@/components/status-badge'
import { navigate, Redirect, usePath, useSearch } from '@/lib/router'

export function ConnectionsSheet() {
  const me = useMe()
  const path = usePath()
  const connected = new URLSearchParams(useSearch()).has('connected')
  const list = <Redirect to="/connections" />
  let segments: string[]
  try { segments = path.replace(/\/$/, '').split('/').slice(2).map(decodeURIComponent) } catch { return list }
  const [id, kind] = segments
  if (!id || !me.data) return list
  if (id === 'new') {
    const item = segments.length === 2 && integration(kind)
    return item ? <ConnectSheet key={item.name} me={me.data} item={item} /> : list
  }
  return segments.length === 1 ? <ConnectionSheet key={id} connectionId={id} connected={connected} /> : list
}

export function ConnectionsSettings() {
  const phone = useMedia(PHONE)
  const connections = useConnections()
  const quick = useQuickConnect()
  const returned = new URLSearchParams(useSearch()).get('error') ?? undefined
  const [query, setQuery] = useState('')
  if (!connections.data) return connections.error ? <LoadError of={connections} /> : <div className="flex flex-col gap-4"><ConnectionSearch value="" onChange={() => undefined} /><SettingsSkeleton rows={Array(phone ? 12 : 8).fill({ title: 'Connection name', ...!phone && { note: 'What this connection is for', action: 'button' } })} /></div>
  const { found: rows, missed } = searchConnections({ rows: connectionRows({ items: INTEGRATIONS, connections: connections.data }), query, words: ({ title, note }) => `${title} ${note}`, kind: ({ item, connection }) => item?.name ?? connection?.kind ?? '' })
  const enter = () => {
    const [row] = rows
    if (!query.trim() || missed || !row) return
    if (row.item && !phone && quick.direct(row.item)) quick.connect(row.item)
    else navigate(hrefOf(row))
  }
  return <div className="flex flex-col gap-4">
    <ErrorNote message={returned} />
    <AccessFailures />
    <ConnectionSearch value={query} onChange={setQuery} onEnter={enter} />
    {missed && <Missed query={query} />}
    {phone ? <PhoneConnections rows={rows} /> : <Rows>{rows.map((row) => <Row key={row.key} icon={<Glyph name={row.brand} size={20} />} title={row.title} note={row.item && !row.connection ? quick.noteOf(row.item) : row.note} href={hrefOf(row)}>
      {row.connection ? <StatusBadge status={row.connection.status} /> : row.item && <ConnectAction item={row.item} quick={quick} />}
    </Row>)}</Rows>}
  </div>
}

const hrefOf = (row: ConnectionItem) => row.href ?? `/connections/new/${row.item?.name}`

function PhoneConnections({ rows }: { rows: ConnectionItem[] }) {
  const connected = rows.filter(({ connection }) => connection)
  const others = rows.filter(({ connection }) => !connection)
  return <>
    {connected.length > 0 && <Rows>{connected.map((row) => <PhoneConnection key={row.key} row={row} />)}</Rows>}
    {others.length > 0 && <Rows>{others.map((row) => <PhoneConnection key={row.key} row={row} />)}</Rows>}
  </>
}

function PhoneConnection({ row }: { row: ConnectionItem }) {
  const note = row.connection && accountNote(row)
  const href = hrefOf(row)
  return <a href={href} data-connection-path={href} className="grid min-h-13 grid-cols-[24px_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-4 py-3 wrap-anywhere [&>svg]:mt-0.5 text-ink no-underline active:bg-hover">
      <Glyph name={row.brand} size={20} />
      <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="font-medium">{row.title}</span>
        {row.connection ? <StatusBadge status={row.connection.status} /> : <><span className="sr-only">Connect</span><I icon={PlusSignIcon} size={18} className="text-mute" /></>}
      </span>
      {note && <span className="col-start-2 text-caption text-mute">{note}</span>}
    </a>
}

function ConnectAction({ item, quick }: { item: Integration; quick: ReturnType<typeof useQuickConnect> }) {
  return <Button size="sm" variant="ghost" disabled={quick.pending} onClick={(event) => {
    event.preventDefault()
    event.stopPropagation()
    if (quick.direct(item)) quick.connect(item)
    else navigate(`/connections/new/${item.name}`)
  }}>Connect</Button>
}
