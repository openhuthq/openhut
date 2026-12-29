import { AccessFailures } from './access-failures'
import { PHONE, useMedia } from '@/lib/media'
import { ConnectionPage } from './connection-page'
import { afterPageChange } from '@/components/push-list'
import { useContext, useEffect, useRef, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Glyph } from '@/components/glyph'
import { Row, Rows } from '@/components/rows'
import { DialogCard, InWindow } from '@/components/window'
import { useConnections } from '@/db/connections'
import { byName, INTEGRATIONS, searchConnections, type Integration } from '@/config/catalog'
import { ConnectSheet, useQuickConnect } from '@/features/connections/components/connect-sheets'
import { useMe } from '@/db/people'
import { useMoreBelow } from '@/lib/more-below'
import { cn } from '@/lib/utils'

export function AddConnectionDialog({ onClose }: { onClose: () => void }) {
  const phone = useMedia(PHONE)
  const connected = new Set((useConnections().data ?? []).map((connection) => connection.kind))
  const quick = useQuickConnect()
  const me = useMe().data
  const [query, setQuery] = useState('')
  const [connecting, setConnecting] = useState<Integration>()
  const lastPick = useRef<string>(undefined)
  useEffect(() => {
    if (!phone) return
    const trigger = document.activeElement
    return () => {
      if (trigger instanceof HTMLButtonElement) afterPageChange(() => {
        if (trigger.isConnected && !trigger.closest('[inert], [aria-hidden=true]')) trigger.focus()
      })
    }
  }, [phone])
  useEffect(() => {
    if (!phone) return
    if (connecting) {
      lastPick.current = connecting.name
    } else if (lastPick.current) {
      const name = lastPick.current
      return afterPageChange(() => document.querySelector(`[data-add-connection="${CSS.escape(name)}"]`)?.closest('button')?.focus())
    }
  }, [phone, connecting])
  const list = useMoreBelow<HTMLDivElement>()
  const words = query.trim().toLowerCase()
  const have = words ? INTEGRATIONS.find((item) => item.name !== 'mcp' && connected.has(item.name) && item.title.toLowerCase().includes(words)) : undefined
  const { found, missed } = searchConnections({ rows: INTEGRATIONS.filter((item) => item.name === 'mcp' || !connected.has(item.name)), query, words: (item) => `${item.title} ${item.short}`, kind: (item) => item.name })
  const items = missed && have ? [] : found
  const connect = (item: Integration) => !phone && quick.direct(item) ? quick.connect(item) : setConnecting(item)
  const enter = () => { if (words && !missed && items[0] && !quick.pending) connect(items[0]) }
  const rows = (list: Integration[]) => <>
    {missed && <Missed query={query} have={have?.title} />}
    <Rows>{list.map((item) => <Row key={item.name} icon={<Glyph name={item.name} size={20} />} title={item.title} note={quick.noteOf(item)} disabled={quick.pending} onClick={() => connect(item)}>
      <span data-add-connection={item.name} className="text-caption text-mute">Connect</span>
    </Row>)}</Rows>
  </>
  const back = useContext(InWindow)
  if ((back || phone) && connecting && me) return <InWindow value={back && 'Add connection'}><ConnectSheet me={me} item={connecting} onClose={() => setConnecting(undefined)} /></InWindow>
  if (back || phone) return <ConnectionPage title="Add connection" onClose={onClose}>
    <div className="shrink-0 px-4 pb-3"><ConnectionSearch value={query} onChange={setQuery} onEnter={enter} /></div>
    <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-6">
      <AccessFailures />
      {rows(byName(items, (item) => item.title))}
    </div>
  </ConnectionPage>
  return <DialogCard title="Add connection" onClose={onClose} className="h-[min(500px,calc(100vh-48px))] w-[440px] pb-0">
    <ConnectionSearch autoFocus value={query} onChange={setQuery} onEnter={enter} />
    <AccessFailures />
    <div ref={list.ref} className={cn('no-scrollbar -mx-2.5 min-h-0 flex-1 overflow-y-auto pb-3', list.more && '[mask-image:linear-gradient(to_bottom,#000_calc(100%-32px),transparent)]')}>
      {rows(items)}
    </div>
    {connecting && me && <ConnectSheet me={me} item={connecting} onClose={() => setConnecting(undefined)} />}
  </DialogCard>
}

export function Missed({ query, have }: { query: string; have?: string }) {
  return <p role="status" className="m-0 px-2.5 py-3 text-caption text-mute phone:px-0">{have ? `${have} is already connected.` : `“${query.trim()}” isn’t in this list. Another way to reach it:`}</p>
}

export function ConnectionSearch({ value, onChange, onEnter, autoFocus }: { value: string; onChange: (value: string) => void; onEnter?: () => void; autoFocus?: boolean }) {
  return <Input type="search" autoFocus={autoFocus} value={value} onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) onEnter?.() }} onChange={(event) => onChange(event.target.value)} placeholder="Search connections" aria-label="Search connections" />
}
