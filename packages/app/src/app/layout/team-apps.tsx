import './publish-motion.css'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { mutationOptions, useIsMutating, useMutation, useMutationState, useQuery, useQueryClient, type MutationState, type QueryClient } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { Tick02Icon } from '@hugeicons/core-free-icons'
import { CopyButton } from '@/components/copy-button'
import { ErrorNote } from '@/components/error-note'
import { CloudflareSetup } from '@/features/connections'
import { ICONS } from '@/components/icons'
import { Glyph } from '@/components/glyph'
import { AppIcon, useAppBy } from '@/components/team-app-card'
import { ConfirmDialog } from '@/components/confirm-button'
import { Button } from '@/components/ui/button'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { Combobox, ComboboxChip, ComboboxChips, ComboboxChipsInput, ComboboxContent, ComboboxEmpty, ComboboxItem, ComboboxItemIndicator, ComboboxList } from '@/components/ui/combobox'
import { MENU_TICK } from '@/components/ui/dropdown-menu'
import { I } from '@/components/ui/icon'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { PersonFace } from '@/components/person-face'
import { PhoneHeader } from '@/components/push-list'
import { PHONE, useMedia } from '@/lib/media'
import { personName } from '@/lib/format'
import { useIsAdmin, useOwner, usePeople } from '@/db/people'
import { request, RequestError } from '@/lib/api-client'
import { navigate, usePath, useSearch } from '@/lib/router'
import { notice } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { app, useTeamApps, type TeamApp } from '@/db/team-apps'

const review = z.object({
  ...app,
  artifact: z.string(),
  release: z.string(),
  host: z.nullable(z.string()),
  html: z.string(),
  publishing: z.optional(z.boolean()),
  viewers: z.array(z.string()),
  members: z.array(z.string()),
  files: z.number(),
  pushed: z.nullable(z.string()),
  code: z.object({ remote: z.nullable(z.string()), note: z.nullable(z.string()), reconnect: z.boolean() }),
})
const result = z.union([z.object({ url: z.nullable(z.string()) }), z.object({ publishing: z.literal(true) })])
type Draft = TeamApp & z.infer<typeof review>
const signIn = z.object({ ways: z.array(z.string()) })
const progress = z.object({ publishing: z.boolean(), published: z.nullable(z.string()) })
const root = '/api/team-apps'
const CHANGED = 'This app changed. Load the latest version.'
const AND = new Intl.ListFormat('en-US', { type: 'conjunction' })
const link = (id: string) => '/apps' + (id ? '?open=team-apps&id=' + encodeURIComponent(id) : '')
const said = (error: Error) => error instanceof RequestError ? error.message : 'OpenHut didn’t answer. Check your connection and try again.'

function failure({ app, error, viewers }: { app: TeamApp; error?: Error | null; viewers?: string[] | null }) {
  let left = 'This version didn’t publish.'
  if (app.live === app.version) left = 'Access wasn’t saved.'
  if (viewers === null) left = app.title + ' may still be open.'
  if (!error) return left + ' Try again.'
  if (error.message.includes('Reopen the ')) return CHANGED
  return error.message.startsWith('Cloudflare ') ? left + ' Try again, or reconnect Cloudflare.' : said(error)
}

export const publishing = ({ client, app }: { client: QueryClient; app: Draft }) => mutationOptions({
  mutationKey: ['publish', app.id, app.release],
  networkMode: 'always',
  mutationFn: (viewers: string[] | null) =>
    request({
      schema: result,
      method: 'POST',
      path: root + '/' + app.id + (viewers ? '/publish' : '/unpublish'),
      body: {
        release: app.release,
        host: app.host,
        ...(viewers && { viewers }),
      },
    }),
  onSuccess: () => {
    void client.resetQueries({ queryKey: ['publish', app.id, app.release] })
    void client.invalidateQueries({ queryKey: ['team-apps'] })
  },
  onError: (error, viewers) => {
    if (!client.getQueryCache().find({ queryKey: ['team-app', app.id] })?.isActive()) notice({ title: app.title, note: failure({ app, error, viewers }), failure: true })
  },
})

export function TeamApps({ onClose }: { onClose: () => void }) {
  const admin = useIsAdmin()
  const query = new URLSearchParams(useSearch())
  const id = admin ? query.get('id') ?? '' : ''
  const [setup, setSetup] = useState(query.get('setup') === '1')
  const [reading, setReading] = useState(false)
  const sending = useIsMutating({ mutationKey: ['publish', id] }) > 0
  const client = useQueryClient()
  const list = useTeamApps()
  const draft = useQuery({
    queryKey: ['team-app', id],
    enabled: !!id,
    retry: false,
    gcTime: 0,
    refetchOnReconnect: false,
    queryFn: () => request({ schema: review, path: root + '/' + encodeURIComponent(id) }),
  })
  const connecting = admin && (setup || query.has('ticket') || query.has('canceled'))
  if (!id && !connecting) return null
  if (connecting && (list.data || (query.has('ticket') && !list.error))) {
    return (
      <CloudflareSetup
        id={id}
        base={list.data?.base}
        ticket={query.get('ticket')}
        canceled={query.get('canceled')}
        onClose={onClose}
        onReady={() => {
          setSetup(false)
          navigate(link(id), true)
          void list.refetch()
          void client.resetQueries({ queryKey: ['team-app', id] })
        }}
      />
    )
  }
  const listed = list.data?.apps.find((each) => each.id === id)
  const app = draft.data && !list.isPending && { slug: '', icon: null, ...listed, ...draft.data }
  const wanted = connecting ? list : draft
  const failed = wanted.errorUpdateCount > 0
  return (
    <Dialog size="confirm" dismissable={!sending && !reading} onClose={onClose} onEscape={onClose} className="flex flex-col overflow-hidden">
      <div className="mx-auto mt-2 hidden h-1 w-9 shrink-0 rounded-full bg-mid phone:block" />
      <span role="status" className="sr-only">{app || failed ? '' : 'Loading'}</span>
      {app ? <Publish key={app.release} app={app} onClose={onClose} onRead={setReading} reconnect={() => setSetup(true)} /> : <>
        <Head app={listed} title={connecting ? 'Cloudflare' : undefined} onClose={onClose} />
        {wanted.error && <ErrorNote className="mx-5 mb-2 w-auto px-0" message={said(wanted.error)} />}
        {failed && !wanted.error && <p className="mx-5 mt-0 mb-2 py-2.5 text-sm text-mute">Trying again…</p>}
        {!failed && <div className="grid animate-late gap-4 px-5 pt-1 pb-2">
          {listed?.live && listed.live !== listed.version && <Skeleton className="h-10.5" />}
          {list.data?.base && <><Skeleton className={listed?.live ? 'h-14' : 'h-10'} /><Skeleton className="h-24" /></>}
          {listed?.live && <Skeleton className="h-16" />}
          <Skeleton className={list.data?.base ? 'h-7 w-28' : 'h-21'} />
        </div>}
        <Foot>
          {failed ? <>
            <Button size="block" className="w-auto flex-1" variant="secondary" onClick={onClose}>Close</Button>
            <Button size="block" className="w-auto flex-1" disabled={wanted.isFetching} focusableWhenDisabled onClick={() => void wanted.refetch()}>Try again</Button>
          </> : <Skeleton className="h-10 flex-1 animate-late rounded-lg phone:h-11" />}
        </Foot>
      </>}
    </Dialog>
  )
}

function Head({ app, title, onClose }: { app?: TeamApp; title?: string; onClose: () => void }) {
  const by = useAppBy(app)
  const verb = app?.live === app?.version ? 'Access to ' : 'Publish '
  return <div className="flex shrink-0 items-center gap-3 px-5 pt-5 pb-4">
    {app && <AppIcon app={app} className="size-12 rounded-xl text-xl" />}
    <div className="min-w-0 flex-1">
      <DialogTitle className="line-clamp-3 wrap-anywhere">{title ?? (app ? verb + app.title : 'Team app')}</DialogTitle>
      {app && <p className="m-0 mt-1 flex items-center gap-1.5 text-caption text-mute">
        {by?.face}
        {by && <span className="-mr-0.5 truncate">{by.name}</span>}
        <span className="shrink-0">{by && '· '}Version {app.version}</span>
      </p>}
    </div>
    <Button aria-label="Close" size="icon" variant="ghost" onClick={onClose}>{ICONS.x}</Button>
  </div>
}

function Host({ host }: { host: string }) {
  const dot = host.indexOf('.')
  return <><span className="text-ink">{host.slice(0, dot)}</span><wbr />{host.slice(dot)}</>
}

function Foot({ children }: { children: ReactNode }) {
  return <div className="flex shrink-0 items-center gap-2 px-5 pt-3 pb-5">{children}</div>
}

function Publish({ app, onClose, onRead, reconnect }: { app: Draft; onClose: () => void; onRead: (open: boolean) => void; reconnect: () => void }) {
  const email = useOwner()
  const path = usePath()
  const who = useWho()
  const client = useQueryClient()
  const [picked, setPicked] = useState<string[]>()
  const watch = ['publish', app.id, app.release]
  const change = useMutation(publishing({ client, app }))
  const last = useMutationState<MutationState<z.infer<typeof result>, Error, string[] | null>>({ filters: { mutationKey: watch }, select: (each) => each.state }).at(-1)
  const cache = client.getMutationCache()
  useEffect(() => () => cache.findAll({ mutationKey: ['publish', app.id], status: 'error' }).forEach((old) => cache.remove(old)), [cache, app.id])
  const sending = last?.status === 'pending'
  const send = (viewers: string[] | null) => { if (!client.isMutating({ mutationKey: watch })) change.mutate(viewers) }
  const saved = app.viewers.filter((v) => app.members.includes(v))
  const viewers = picked ?? last?.variables ?? (app.viewers.length ? saved : app.members.filter((v) => v === email))
  const watching = last?.data ? 'publishing' in last.data : !!app.publishing
  const status = useQuery({
    queryKey: watch, enabled: watching, gcTime: 0,
    queryFn: () => request({ schema: progress, path: root + '/' + app.id + '/status' }),
    refetchInterval: q => q.state.data?.publishing === false ? false : 4000,
  })
  const waiting = !sending && watching && status.data?.publishing !== false
  const busy = waiting || (sending && !!last.variables)
  const done = last?.data && 'url' in last.data ? last.data : undefined
  const online = watching ? status.data?.published === app.release : !!done?.url
  useEffect(() => {
    if (watching && online) void client.invalidateQueries({ queryKey: ['team-apps'] })
  }, [watching, online, client])
  const current = app.live === app.version
  if (busy || online) {
    const dots = online ? 16 : 4
    const doing = current ? 'Saving access to ' : 'Publishing '
    const landed = current ? 'Access saved' : app.title + ' is live'
    return <>
      <Button aria-label="Close" size="icon" variant="ghost" className="absolute top-7 right-5 z-10 phone:top-8.5" onClick={onClose}>{ICONS.x}</Button>
      <div className="flex min-h-0 flex-col items-center gap-3 overflow-y-auto px-6 pt-12 pb-5 text-center">
        <div key={String(online)} className={'relative mb-4 grid size-[104px] shrink-0 place-items-center rounded-full ' + (online ? 'app-live bg-emerald-500/10' : 'bg-sky-500/10')}>
          <div aria-hidden className="app-orbit">{Array.from({ length: dots }, (_, i) =>
            <i key={i} style={{ '--i': i * 360 / dots + 'deg', background: ['#25b68b', '#9781ef', '#f9ad51', '#58afe6'][i % 4] } as CSSProperties} />)}</div>
          <AppIcon app={app} className="app-flight size-14 rounded-xl text-2xl" />
          {online && <span className="absolute right-0 bottom-0 grid size-7 place-items-center rounded-full bg-emerald-600 text-white"><I icon={Tick02Icon} /></span>}
        </div>
        <DialogTitle aria-live="polite" className="wrap-anywhere">{online ? landed : doing + app.title + '…'}</DialogTitle>
        {app.host && <p className="m-0 text-sm text-mute wrap-anywhere [&>svg]:mr-1.5 [&>svg]:inline">{ICONS.lock}<Host host={app.host} /></p>}
        <p aria-live="polite" className="m-0 min-h-lh text-sm text-body wrap-anywhere">{online && `Only ${who(viewers)} can open it.`}</p>
      </div>
      <Foot>
        {!online && <p className="m-0 grid h-10 flex-1 place-items-center text-sm text-mute select-none phone:h-11">{waiting && 'You can close this window.'}</p>}
        {online && <Button size="block" className="w-auto flex-1" variant="secondary" onClick={onClose}>Done</Button>}
        {online && app.host && <CopyButton label="Copy link" size="block" className="w-auto flex-1" text={'https://' + app.host} />}
        {online && app.host && <Button size="block" className="w-auto flex-1" href={'https://' + app.host} target="_blank" rel="noopener noreferrer">Open app</Button>}
      </Foot>
    </>
  }
  if (done) return <>
    <Head app={app} title={app.title + ' is offline'} onClose={onClose} />
    <p className="m-0 px-5 pb-2 text-sm text-mute">Its saved data stays. When you publish it again, choose who can open it.</p>
    <Foot><Button size="block" autoFocus onClick={onClose}>Done</Button></Foot>
  </>
  const error = !sending && (last?.error || watching) ? failure({ app, error: last?.error, viewers: last?.variables }) : undefined
  const draftOpen = path === '/apps/' + app.id || path.endsWith('/a/' + app.artifact)
  return (
    <>
      <Head app={app} onClose={onClose} />
      <div className="min-h-0 overflow-y-auto">
        <div className="grid gap-4 px-5 pt-1 pb-2 text-sm">
          {app.live && !current && <p className="m-0 text-mute">Version {app.live} stays live for the same people until you publish this one.</p>}
          {!app.host ? <p className="m-0 text-mute">Connect Cloudflare to choose who can open it. Your draft stays private.</p> : <>
            <div className="flex min-w-0 items-center gap-2 rounded-lg bg-soft px-3 py-2.5">
              <Glyph name="cloudflare" size={20} />
              <span className="min-w-0 flex-1 text-caption tracking-tight text-body wrap-anywhere"><Host host={app.host} /></span>
              {app.live && <CopyButton label="Copy link" variant="ghost" text={'https://' + app.host} />}
            </div>
            {!app.members.length ? <p className="m-0 text-mute">Apps open only for verified emails, and your team has none yet. Sign out, then sign in with an email code or Google.</p>
              : <Viewers members={app.members} value={viewers} onChange={setPicked} disabled={sending} />}
          </>}
          <Code {...app.code} files={app.files} pushed={app.pushed} reconnect={app.code.reconnect ? reconnect : undefined} />
          <div className="-mx-2.5 flex items-center justify-between phone:-mx-3">
            <Review html={app.html} onRead={onRead} />
            {app.live && <Unpublish title={app.title} viewers={app.pushed && !current ? [] : app.viewers} disabled={sending} onConfirm={() => send(null)}>{sending ? 'Unpublishing…' : 'Unpublish'}</Unpublish>}
          </div>
        </div>
        <div className="sticky bottom-0 h-px bg-hair" />
        <div className="relative -mt-px h-px bg-card" />
      </div>
      {error && <div className="flex shrink-0 items-center gap-2 px-5 pt-2">
        <ErrorNote className="flex-1 px-0" message={error} />
        {error.includes('Cloudflare') && <Button size="sm" variant="ghost" className="-mr-2.5 phone:-mr-3" onClick={reconnect}>Reconnect</Button>}
      </div>}
      <Foot>
        {current && app.host && <Button size="block" className="w-auto flex-1" variant="secondary" href={'https://' + app.host} target="_blank" rel="noopener noreferrer">Open app</Button>}
        {!current && !draftOpen && <Button size="block" className="w-auto flex-1" variant="secondary" onClick={() => { onClose(); navigate('/apps/' + app.id) }}>Try draft</Button>}
        {!app.host && <Button size="block" className="w-auto flex-[2]" onClick={reconnect}>Connect Cloudflare</Button>}
        {app.host && error === CHANGED && <Button size="block" className="w-auto flex-[2]" onClick={() => void client.resetQueries({ queryKey: ['team-app', app.id] })}>Load latest</Button>}
        {app.host && error !== CHANGED && <Button size="block" className="w-auto flex-[2]" disabled={!viewers.length || viewers.length > 50 || sending} onClick={() => send(viewers)}>{current ? 'Save access' : 'Publish'}</Button>}
      </Foot>
    </>
  )
}

function Review({ html, onRead }: { html: string; onRead: (open: boolean) => void }) {
  const phone = useMedia(PHONE)
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const code = <pre tabIndex={0} role="region" aria-label="App code" className="m-0 max-h-64 overflow-auto rounded-lg border border-transparent p-3 text-xs break-all whitespace-pre-wrap outline-none focus-visible:border-ink phone:max-h-none phone:min-h-0 phone:flex-1 phone:px-4">{html}</pre>
  if (phone) return <>
    <Button variant="quiet" size="sm" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>Review code{ICONS.chevd}</Button>
    {open && <Dialog size="full" nested label="Review code" onClose={close} className="flex-col">
      <PhoneHeader title="Review code" label="Review code" onClose={close} />
      {code}
    </Dialog>}
  </>
  return <Popover onOpenChange={onRead}>
    <PopoverTrigger render={<Button variant="quiet" size="sm" />}>Review code{ICONS.chevd}</PopoverTrigger>
    <PopoverContent align="start" aria-label="Review code" className="w-105 max-w-none p-0">{code}</PopoverContent>
  </Popover>
}

function Unpublish({ title, viewers, disabled, onConfirm, children }: { title: string; viewers: string[]; disabled: boolean; onConfirm: () => void; children: ReactNode }) {
  const [asking, setAsking] = useState(false)
  const who = useWho()
  return <>
    <Button size="sm" variant="destructive-ghost" disabled={disabled} focusableWhenDisabled onClick={() => setAsking(true)}>{children}</Button>
    <ConfirmDialog open={asking} onOpenChange={setAsking} question={`Unpublish ${title}?`} detail={`It stops working right away for ${who(viewers)}. Its saved data stays.`} action="Unpublish" onConfirm={onConfirm} />
  </>
}

export function Code({ remote, note, files, pushed, reconnect }: { remote: string | null; note: string | null; files: number; pushed: string | null; reconnect?: () => void }) {
  if (!remote && !note && !pushed && !reconnect) return null
  const repo = remote?.split('/').slice(-2).join('/').replace(/\.git$/, '')
  const kept = repo && `It’s in your Cloudflare account, as ${repo}. To change it, create an access token for it there.`
  const line = note ?? (reconnect ? 'Reconnect once to keep the code in Git too.' : kept)
  return <div className="grid min-w-0 gap-0.5">
    <div className="flex min-w-0 items-center gap-1.5">
      <span className="min-w-0 flex-1 font-medium">Code in Git</span>
      {reconnect && <Button variant="ghost" size="sm" className="-mr-2.5 phone:-mr-3" onClick={reconnect}>Reconnect Cloudflare</Button>}
      {!reconnect && remote && <CopyButton label="Copy clone command" variant="ghost" size="sm" className="-mr-2.5 phone:-mr-3" text={'git clone ' + remote} />}
    </div>
    {pushed && <p className="m-0 text-caption text-mute wrap-anywhere">{files} {files === 1 ? 'file' : 'files'}. {pushed}</p>}
    {line && <p className={cn('m-0 text-caption wrap-anywhere', note ? 'text-body' : 'text-mute')}>{line}</p>}
  </div>
}

function useNames() {
  const names = new Map(usePeople().data?.map((p) => [p.email, p.name]))
  return (email: string) => names.get(email) || personName(email)
}

function useWho() {
  const email = useOwner()
  const name = useNames()
  return (viewers: string[]) => {
    const people = viewers.map((v) => v === email ? 'you' : name(v))
    return AND.format(people.length > 4 ? [...people.slice(0, 3), people.length - 3 + ' others'] : people) || 'everyone'
  }
}

function Viewers({ members, value, onChange, disabled }: { members: string[]; value: string[]; onChange: (emails: string[]) => void; disabled: boolean }) {
  const phone = useMedia(PHONE)
  const ways = useQuery({ queryKey: ['app-sign-in'], retry: false, queryFn: () => request({ schema: signIn, path: root + '/sign-in' }) }).data?.ways
  const how = ways?.length ? ', with ' + new Intl.ListFormat('en', { type: 'disjunction' }).format(ways) : ''
  const name = useNames()
  const only = value.length < 50 ? 'Only these people can sign in' + how + '.' : 'Up to 50 people.'
  return <div className="grid min-w-0 gap-2">
    <span className="font-medium">Share with</span>
    <Combobox multiple autoHighlight items={members} value={value} disabled={disabled}
      onValueChange={(emails, details) => {
        if (details.reason !== 'escape-key') return onChange(emails)
        details.cancel()
        details.allowPropagation()
      }}
      filter={(email, query) => !query.trim() || (!value.includes(email) && (name(email) + ' ' + email).toLowerCase().includes(query.trim().toLowerCase()))}>
      <ComboboxChips aria-label="Viewers">
        {value.map(email => <ComboboxChip key={email} className="h-8 rounded-full pl-1 phone:h-10" aria-label={email} removeLabel={`Remove ${name(email)}, ${email}`}>
          <PersonFace name={name(email)} email={email} size={24} />
          <span className="truncate" title={email}>{name(email)}</span>
        </ComboboxChip>)}
        <ComboboxChipsInput className="h-8 phone:text-base" placeholder="Add people" aria-label="Add people" />
      </ComboboxChips>
      <ComboboxContent side={phone ? 'top' : 'bottom'} className="phone:max-h-[min(var(--available-height),11rem)]">
        <ComboboxEmpty><div className="p-2 text-mute">No other verified teammate matches</div></ComboboxEmpty>
        <ComboboxList>{(email: string) => <ComboboxItem key={email} value={email} className="h-auto py-1.5 phone:h-auto phone:min-h-11" disabled={value.length >= 50 && !value.includes(email)}>
          <PersonFace name={name(email)} email={email} size={28} />
          <span className="grid min-w-0 flex-1"><span className="truncate">{name(email)}</span><span className="truncate text-caption text-mute">{email}</span></span>
          <ComboboxItemIndicator>{MENU_TICK}</ComboboxItemIndicator>
        </ComboboxItem>}</ComboboxList>
      </ComboboxContent>
    </Combobox>
    <p className="m-0 flex items-start gap-1.5 text-caption text-mute [&>svg]:mt-0.5 phone:[&>svg]:mt-1 [&>svg]:shrink-0">{ICONS.lock}{value.length ? only : 'Add at least one person.'}</p>
  </div>
}
