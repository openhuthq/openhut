import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { CloudflareSetup } from '@/features/connections'
import { ICONS } from '@/components/icons'
import { Glyph } from '@/components/glyph'
import { Face } from '@/components/bot-face'
import { artifactPath } from '@/config/paths'
import { useBots } from '@/db/bots'
import { Button, Press } from '@/components/ui/button'
import { Dialog, DialogFoot, DialogHead, DialogTitle } from '@/components/ui/dialog'
import { Combobox, ComboboxChip, ComboboxChips, ComboboxChipsInput, ComboboxContent, ComboboxEmpty, ComboboxItem, ComboboxItemIndicator, ComboboxList } from '@/components/ui/combobox'
import { MENU_TICK } from '@/components/ui/dropdown-menu'
import { PersonFace } from '@/components/person-face'
import { PHONE, useMedia } from '@/lib/media'
import { personName } from '@/lib/format'
import { withBase } from '@/lib/base'
import { useOwner, usePeople } from '@/db/people'
import { request } from '@/lib/api-client'
import { navigate, useSearch } from '@/lib/router'

const app = {
  id: z.string(),
  bot: z.string(),
  title: z.string(),
  version: z.number(),
  live: z.nullable(z.number()),
}
const directory = z.object({
  base: z.nullable(z.string()),
  apps: z.array(z.object({ ...app, slug: z.string() })),
})
const review = z.object({
  ...app,
  artifact: z.string(),
  release: z.string(),
  host: z.nullable(z.string()),
  html: z.string(),
  viewers: z.array(z.string()),
  members: z.array(z.string()),
})
const result = z.object({ url: z.nullable(z.string()) })
const root = '/api/team-apps'
const link = (id = '') => '/work?open=team-apps' + (id ? '&id=' + encodeURIComponent(id) : '')

export function TeamApps({ onClose }: { onClose: () => void }) {
  const bots = useBots().data
  const query = new URLSearchParams(useSearch())
  const id = query.get('id') ?? ''
  const [setup, setSetup] = useState(false)
  const [returned, setReturned] = useState(false)
  const list = useQuery({
    queryKey: ['team-apps'],
    queryFn: () => request({ schema: directory, path: root + '/' }),
    retry: false,
    gcTime: 0,
  })
  const draft = useQuery({
    queryKey: ['team-app', id],
    enabled: !!id,
    retry: false,
    gcTime: 0,
    queryFn: () => request({ schema: review, path: root + '/' + encodeURIComponent(id) }),
  })
  const error = list.error ?? draft.error
  if (error || !list.data || (id && !draft.data))
    return (
      <Dialog size="confirm" onClose={onClose}>
        <DialogHead title="Team apps" subtitle={error?.message ?? 'Loading…'} onClose={onClose} />
        <DialogFoot>
          <Button onClick={onClose}>Close</Button>
        </DialogFoot>
      </Dialog>
    )
  if (setup || (!returned && (query.has('ticket') || query.has('canceled')))) {
    return (
      <CloudflareSetup
        id={id}
        ticket={query.get('ticket')}
        canceled={query.has('canceled')}
        onClose={onClose}
        onReady={async () => {
          await Promise.all([list.refetch(), id && draft.refetch()])
          setReturned(true)
          setSetup(false)
          navigate(link(id), true)
        }}
      />
    )
  }
  if (id && draft.data) return <Publish key={draft.data.release} data={draft.data} onClose={onClose} reconnect={() => setSetup(true)} />
  return (
    <Dialog size="confirm" onClose={onClose} className="flex flex-col overflow-hidden">
      <DialogHead title="Team apps" onClose={onClose} subtitle={list.data.base ?? 'Connect Cloudflare to publish your first app.'} />
      <div className="grid min-h-0 gap-2 overflow-y-auto p-4">
        {!list.data.apps.length && (
          <p className="text-sm text-mute">Ask a bot to build a private app. Its draft will appear here for review.</p>
        )}
        {list.data.apps.map((item) => {
          const bot = bots?.find((b) => b.id === item.bot)
          return (
            <Press
              key={item.id}
              onClick={() => navigate(link(item.id))}
              className="flex items-center justify-between rounded-lg p-3 text-left hover:bg-soft"
            >
              <span className="flex min-w-0 items-center gap-3">
                {bot && <Face bot={bot} state="idle" size={28} still />}
                <span className="grid min-w-0">
                  <span className="truncate font-medium">{item.title}</span>
                  <span className="truncate text-caption text-mute">
                    {bot?.name ?? 'Bot unavailable'} · v{item.version}
                  </span>
                </span>
              </span>
              <span className="shrink-0 text-caption text-mute">{item.live === item.version ? 'Published' : 'Review draft'}</span>
            </Press>
          )
        })}
        <Press onClick={() => navigate('/settings/mcp')} className="flex items-center justify-between gap-3 rounded-lg p-3 text-left hover:bg-soft">
          <span className="grid">
            <span className="text-sm font-medium">Connect a coding agent</span>
            <span className="text-caption text-mute">T3 Code, Claude Code or Codex</span>
          </span>
          <span className="flex items-center gap-2">
            <Glyph name="t3code" size={28} />
            <Glyph name="claude" size={21} />
            <Glyph name="codex" size={21} />
          </span>
        </Press>
      </div>
      <DialogFoot>
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Button onClick={() => setSetup(true)}>{list.data.base ? 'Reconnect' : 'Connect Cloudflare'}</Button>
      </DialogFoot>
    </Dialog>
  )
}

function Publish({ data, onClose, reconnect }: { data: z.infer<typeof review>; onClose: () => void; reconnect: () => void }) {
  const bot = useBots().data?.find((b) => b.id === data.bot)
  const email = useOwner()
  const [picked, setPicked] = useState<string[]>()
  const viewers =
    picked ?? (data.viewers.length ? data.viewers.filter((v) => data.members.includes(v)) : data.members.filter((v) => v === email))
  const change = useMutation({
    mutationFn: (remove: boolean) =>
      request({
        schema: result,
        method: 'POST',
        path: root + '/' + data.id + (remove ? '/unpublish' : '/publish'),
        body: {
          release: data.release,
          host: data.host,
          ...(remove ? {} : { viewers }),
        },
      }),
  })
  if (change.data)
    return (
      <Dialog size="confirm" onClose={onClose}>
        <DialogHead title={change.data.url ? 'App published' : 'App offline'} subtitle={change.data.url ?? 'Your app data is retained.'} />
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Done
          </Button>
          {change.data.url && (
            <Button href={change.data.url} target="_blank" rel="noopener noreferrer">
              Open app
            </Button>
          )}
        </DialogFoot>
      </Dialog>
    )
  const current = data.live === data.version
  const preview = withBase(artifactPath({ botId: data.bot, threadId: data.bot, artifactId: data.artifact }))
  return (
    <Dialog size="confirm" onClose={onClose} className="flex flex-col overflow-hidden">
      <div className="mx-auto mt-2 hidden h-1 w-9 shrink-0 rounded-full bg-mid phone:block" />
      <div className="flex items-center gap-3 px-5 pt-5 pb-4">
        {bot && <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-soft"><Face bot={bot} state="idle" size={36} still /></div>}
        <div className="min-w-0 flex-1">
          <DialogTitle className="truncate text-lg font-semibold tracking-tight">{(current ? 'Manage ' : 'Publish ') + data.title}</DialogTitle>
          <p className="m-0 mt-0.5 truncate text-caption text-mute">{bot?.name ?? 'Bot unavailable'} · Version {data.version}</p>
        </div>
        <Button aria-label="Close" size="icon" variant="ghost" onClick={onClose}>{ICONS.x}</Button>
      </div>
      <div className="grid min-h-0 gap-4 overflow-y-auto px-5 pt-1 pb-4 text-sm">
        {!data.host ? <p className="text-mute">Connect Cloudflare to choose viewers. Your draft stays private.</p> : <>
          <div className="grid min-w-0 gap-2">
            <div className="flex min-w-0 items-center gap-2 rounded-lg bg-soft px-3 py-2.5">
              <Glyph name="cloudflare" size={20} />
              <span className="min-w-0 text-[13px] tracking-tight wrap-anywhere">{data.host.split('.')[0]}<span className="text-mute">{data.host.slice(data.host.indexOf('.'))}</span></span>
            </div>
          </div>
          {!data.members.length ? <p className="text-mute">Verify your OpenHut email before publishing.</p>
            : <Viewers members={data.members} value={viewers} onChange={setPicked} disabled={change.isPending} />}
        </>}
        <details className="text-caption text-mute">
          <summary className="cursor-pointer">Review code</summary>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-soft p-3 text-xs text-ink">{data.html}</pre>
        </details>
        {data.live && <Button variant="destructive-ghost" disabled={change.isPending} onClick={() => change.mutate(true)}>Unpublish</Button>}
        {change.error && <div role="alert" className="grid gap-2 text-sm wrap-anywhere">
          <p>{change.error.message}</p>
          <Button variant="ghost" onClick={reconnect}>Reconnect Cloudflare</Button>
        </div>}
      </div>
      <div className="flex shrink-0 items-center gap-2 px-5 pt-1 pb-5">
        {bot && <Button size="block" className="w-auto flex-1" variant="secondary" href={preview} target="_blank" rel="noopener noreferrer">Preview</Button>}
        {!data.host ? <Button size="block" className="w-auto flex-[2]" onClick={reconnect}>Connect Cloudflare</Button> :
          <Button size="block" variant="ink" className="w-auto flex-[2]" disabled={!viewers.length || viewers.length > 50 || change.isPending} onClick={() => change.mutate(false)}>
            {change.isPending ? 'Updating…' : current ? 'Save access' : 'Publish'}
          </Button>}
      </div>
    </Dialog>
  )
}

function Viewers({ members, value, onChange, disabled }: { members: string[]; value: string[]; onChange: (emails: string[]) => void; disabled: boolean }) {
  const phone = useMedia(PHONE)
  const names = new Map(usePeople().data?.map((p) => [p.email, p.name]))
  const name = (email: string) => names.get(email) || personName(email)
  return <div className="grid min-w-0 gap-2">
    <span className="font-medium">Share with</span>
    <Combobox multiple items={members} value={value} disabled={disabled} onValueChange={onChange}
      filter={(email, query) => (name(email) + ' ' + email).toLowerCase().includes(query.trim().toLowerCase())}>
      <ComboboxChips aria-label="Viewers">
        {value.map(email => <ComboboxChip key={email} className="h-8 rounded-full pl-1 phone:h-10" aria-label={email} removeLabel={'Remove ' + name(email)}>
          <PersonFace name={name(email)} email={email} size={24} />
          <span className="truncate" title={email}>{name(email)}</span>
        </ComboboxChip>)}
        <ComboboxChipsInput className="h-8 phone:text-base" placeholder="Add people" aria-label="Add people" />
      </ComboboxChips>
      <ComboboxContent side={phone ? 'top' : 'bottom'} className="phone:max-h-[min(var(--available-height),11rem)]">
        <ComboboxEmpty><div className="p-2 text-mute">No matching verified teammates</div></ComboboxEmpty>
        <ComboboxList>{(email: string) => <ComboboxItem key={email} value={email} disabled={value.length >= 50 && !value.includes(email)}>
          <PersonFace name={name(email)} email={email} size={28} />
          <span className="grid min-w-0 flex-1"><span className="truncate">{name(email)}</span><span className="truncate text-caption text-mute">{email}</span></span>
          <ComboboxItemIndicator>{MENU_TICK}</ComboboxItemIndicator>
        </ComboboxItem>}</ComboboxList>
      </ComboboxContent>
    </Combobox>
    <p className="m-0 flex items-center gap-1.5 text-caption text-mute">{ICONS.lock}{value.length >= 50 ? 'Up to 50 viewers.' : 'Only these people can sign in.'}</p>
  </div>
}
