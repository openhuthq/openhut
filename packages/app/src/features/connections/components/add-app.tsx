import { PageHeader, DesktopNav } from '@/components/ui/page-header'
import { AccessFailures } from './access-failures'
import { ErrorNote } from '@/components/error-note'
import { PHONE, useMedia } from '@/lib/media'
import { ConnectionPage } from './connection-page'
import { afterPageChange } from '@/components/push-list'
import { useContext, useEffect, useRef, useState } from 'react'
import { Search01Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Glyph } from '@/components/glyph'
import { Row, Rows } from '@/components/rows'
import { I } from '@/components/ui/icon'
import { InWindow } from '@/components/window'
import { useConnections } from '@/db/connections'
import { byName, INTEGRATIONS, type Integration } from '@/config/catalog'
import { ConnectSheet, useQuickConnect } from '@/features/connections/components/connect-sheets'
import { useMe } from '@/db/people'
import { useMoreBelow } from '@/lib/more-below'
import { cn } from '@/lib/utils'

export function AddAppDialog({ onClose }: { onClose: () => void }) {
  const phone = useMedia(PHONE)
  const connected = new Set((useConnections().data ?? []).map((connection) => connection.kind))
  const quick = useQuickConnect()
  const me = useMe().data
  const [query, setQuery] = useState('')
  const [connecting, setConnecting] = useState<Integration>()
  const lastApp = useRef<string>(undefined)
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
      lastApp.current = connecting.name
    } else if (lastApp.current) {
      const name = lastApp.current
      return afterPageChange(() => document.querySelector(`[data-add-app="${CSS.escape(name)}"]`)?.closest('button')?.focus())
    }
  }, [phone, connecting])
  const list = useMoreBelow<HTMLDivElement>()
  const words = query.trim().toLowerCase()
  const items = INTEGRATIONS.filter((item) => (item.name === 'mcp' || !connected.has(item.name)) && `${item.title} ${item.short}`.toLowerCase().includes(words))
  const connect = (item: Integration) => !phone && quick.direct(item) ? quick.connect(item) : setConnecting(item)
  const back = useContext(InWindow)
  if ((back || phone) && connecting && me) return <InWindow value={back && 'Add an app'}><ConnectSheet me={me} item={connecting} onClose={() => setConnecting(undefined)} /></InWindow>
  if (back || phone) return <ConnectionPage title="Add an app" onClose={onClose}>
    <div className="shrink-0 px-4 pb-3"><AppSearch value={query} onChange={setQuery} /></div>
    <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-6">
      <ErrorNote message={quick.error} />
      <AccessFailures />
      <Rows>{byName(items, (item) => item.title).map((item) => <Row key={item.name} icon={<Glyph name={item.name} size={20} />} title={item.title} note={item.short} disabled={quick.pending} onClick={() => connect(item)}>
        <span data-add-app={item.name} className="text-caption font-medium phone:text-[16px] phone:font-normal phone:text-action">Connect</span>
      </Row>)}</Rows>
      {!items.length && <p className="m-0 py-6 text-center text-base text-mute">No app matches “{query.trim()}”.</p>}
    </div>
  </ConnectionPage>
  return <Dialog size="narrow" nested label="Add an app" onClose={onClose} className="flex h-[min(500px,calc(100vh-48px))] w-[min(440px,calc(100vw-32px))] flex-col px-6 pt-5">
    <PageHeader as={DialogTitle} trailing={<DesktopNav onClick={onClose} />} title="Add an app" className="mb-0 w-full px-0 text-left" />
    <label className="mt-2 mb-2 flex h-10 shrink-0 items-center gap-2.5 rounded-[10px] bg-soft px-3 text-mute">
      <I icon={Search01Icon} size={16} />
      <Input type="search" autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search apps" aria-label="Search apps" className="h-auto min-w-0 flex-1 rounded-none border-0 bg-transparent px-0 text-sm focus:border-0" />
    </label>
    <ErrorNote message={quick.error} />
    <AccessFailures />
    <div ref={list.ref} className={cn('no-scrollbar min-h-0 flex-1 overflow-y-auto pb-3', list.more && '[mask-image:linear-gradient(to_bottom,#000_calc(100%-32px),transparent)]')}>
      {items.map((item) => <div key={item.name} className="flex min-h-[54px] items-center gap-3.5">
        <Glyph name={item.name} size={28} />
        <span className="grid min-w-0 flex-1 gap-0.5"><b className="truncate text-sm font-medium">{item.title}</b><small className="truncate text-caption text-mute">{item.short}</small></span>
        <Button variant="ghost" size="sm" disabled={quick.pending} onClick={() => connect(item)}>Connect</Button>
      </div>)}
      {!items.length && <p className="m-0 py-6 text-center text-caption text-mute">No app matches “{query.trim()}”.</p>}
    </div>
    {connecting && me && <ConnectSheet me={me} item={connecting} onClose={() => setConnecting(undefined)} />}
  </Dialog>
}

export function AppSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <label className="flex h-11 shrink-0 items-center gap-2.5 rounded-[10px] bg-soft px-3 text-mute">
    <I icon={Search01Icon} size={16} />
    <Input type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder="Search apps" aria-label="Search apps" className="h-auto min-w-0 flex-1 rounded-none border-0 bg-transparent px-0 text-base focus:border-0" />
  </label>
}
