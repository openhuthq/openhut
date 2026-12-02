import { useState } from 'react'
import { AppSearch } from '@/features/connections/components/add-app'
import { Button, buttonVariants } from '@/components/ui/button'
import { ErrorNote } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { useConnections } from '@/lib/queries/connections'
import { appRows, INTEGRATIONS, integration, type Integration } from '@/config/catalog'
import { ConnectSheet, useQuickConnect } from '@/features/connections/components/connect-sheets'
import { ConnectionSheet } from '@/features/connections/components/manage-sheets'
import { useMe } from '@/lib/queries/people'
import { PILL, Row, Rows, TINT } from '@/components/kit'
import { StatusBadge } from '@/components/status-badge'
import { usePath, useSearch } from '@/lib/router'
import { cn } from '@/lib/utils'

export function AppsSheet() {
  const me = useMe()
  const [, , id = '', kind = ''] = usePath().split('/')
  const connected = new URLSearchParams(useSearch()).has('connected')
  if (!me.data || !id) return null
  if (id === 'new') {
    const item = integration(kind)
    return item ? <ConnectSheet key={item.name} me={me.data} item={item} /> : null
  }
  return <ConnectionSheet key={id} connectionId={decodeURIComponent(id)} connected={connected} />
}

export function AppsSettings() {
  const connections = useConnections()
  const quick = useQuickConnect()
  const returned = new URLSearchParams(useSearch()).get('error') ?? undefined
  const [query, setQuery] = useState(() => String((history.state as { query?: unknown } | null)?.query ?? ''))
  const search = (value: string) => {
    history.replaceState({ ...(history.state as object | null), query: value }, '')
    setQuery(value)
  }
  const words = query.trim().toLowerCase()
  const rows = appRows({ items: INTEGRATIONS, connections: connections.data ?? [] }).filter((row) => `${row.title} ${typeof row.note === 'string' ? row.note : ''}`.toLowerCase().includes(words))
  return <div className="flex flex-col gap-4">
    <ErrorNote message={returned} />
    <AppSearch value={query} onChange={search} />
    {!rows.length && <p className="m-0 py-6 text-center text-[15px] text-mute">No app matches “{query.trim()}”.</p>}
    <Rows>{rows.map((row) => <Row key={row.key} icon={<Glyph name={row.brand} size={20} />} title={row.title} note={row.note} href={row.href ?? (row.item && `/connections/new/${row.item.name}`)}>
      {row.connection ? <StatusBadge status={row.connection.status} /> : row.item && <ConnectAction item={row.item} quick={quick} />}
    </Row>)}</Rows>
  </div>
}

function ConnectAction({ item, quick }: { item: Integration; quick: ReturnType<typeof useQuickConnect> }) {
  if (quick.direct(item)) return <Button type="button" variant="ghost" className={cn(PILL, TINT)} disabled={quick.pending} onClick={(event) => { event.preventDefault(); event.stopPropagation(); quick.connect(item) }}>Connect</Button>
  return <span className={cn(buttonVariants({ variant: 'ghost' }), PILL, TINT)}>Connect</span>
}
