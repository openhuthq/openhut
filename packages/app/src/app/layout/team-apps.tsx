import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { mutationOptions, useIsMutating, useMutation, useMutationState, useQuery, useQueryClient, type MutationState, type QueryClient } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { Tick02Icon } from '@hugeicons/core-free-icons'
import { CopyButton } from '@/components/copy-button'
import { ErrorNote } from '@/components/error-note'
import { Field } from '@/components/ui/field'
import { CloudflareSetup, signInPage } from '@/features/connections'
import { ICONS } from '@/components/icons'
import { Glyph } from '@/components/glyph'
import { AppIcon, useAppBy } from '@/components/team-app-card'
import { ConfirmDialog } from '@/components/confirm-button'
import { Button } from '@/components/ui/button'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { Combobox, ComboboxChip, ComboboxChips, ComboboxChipsInput, ComboboxContent, ComboboxEmpty, ComboboxItem, ComboboxItemIndicator, ComboboxList } from '@/components/ui/combobox'
import { MENU_TICK } from '@/components/ui/dropdown-menu'
import { I } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { PersonFace } from '@/components/person-face'
import { PhoneHeader } from '@/components/push-list'
import { PHONE, useMedia } from '@/lib/media'
import { personName } from '@/lib/format'
import { useIsAdmin, useOwner, usePeople } from '@/db/people'
import { formValues } from '@/lib/form'
import { request, RequestError } from '@/lib/api-client'
import { navigate, usePath, useSearch } from '@/lib/router'
import { notice } from '@/lib/toast'
import { useEasedHeight } from '@/lib/motion'
import { cn } from '@/lib/utils'
import { routeOf } from '@/app/routes'
import { artifactPath } from '@/config/paths'
import { app, useTeamApps, type TeamApp } from '@/db/team-apps'

const review = z.object({
  ...app,
  artifact: z.string(),
  release: z.string(),
  host: z.nullable(z.string()),
  html: z.string(),
  server: z.nullable(z.string()),
  keys: z.array(z.string()),
  publishing: z.optional(z.boolean()),
  failed: z.optional(z.boolean()),
  why: z.optional(z.string()),
  suggested: z.optional(z.string()),
  publishingHost: z.optional(z.string()),
  viewers: z.array(z.string()),
  members: z.array(z.string()),
  files: z.number(),
  note: z.optional(z.string()),
  pushed: z.nullable(z.string()),
  code: z.object({ remote: z.nullable(z.string()), note: z.nullable(z.string()), reconnect: z.boolean() }),
})
const result = z.union([z.object({ url: z.nullable(z.string()) }), z.object({ publishing: z.literal(true) })])
type Draft = TeamApp & z.infer<typeof review>
const keysSaved = z.object({ id: z.string(), keys: z.array(z.string()) })
const progress = z.object({ publishing: z.boolean(), published: z.nullable(z.string()) })
const root = '/api/team-apps'
const CHANGED = 'This app changed. Load the latest version.'
const ADDRESS = /^[a-z0-9]+(-[a-z0-9]+)*$/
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

export const publishing = ({ client, app, address }: { client: QueryClient; app: Draft; address?: string }) => mutationOptions({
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
        ...(viewers && { viewers, address }),
      },
    }),
  onSuccess: () => {
    void client.resetQueries({ queryKey: ['publish', app.id, app.release] })
    void client.invalidateQueries({ queryKey: ['team-apps'] })
  },
  onError: (error, viewers) => {
    void client.invalidateQueries({ queryKey: ['team-apps'] })
    if (!client.getQueryCache().find({ queryKey: ['team-app', app.id] })?.isActive()) notice({ title: app.title, note: failure({ app, error, viewers }), failure: true })
  },
})

export function TeamApps({ onClose }: { onClose: () => void }) {
  const admin = useIsAdmin()
  const query = new URLSearchParams(useSearch())
  const id = admin ? query.get('id') ?? '' : ''
  const [setup, setSetup] = useState(query.get('setup') === '1')
  const [look, setLook] = useState(query.get('look') === '1')
  const [reading, setReading] = useState(false)
  const [picked, setPicked] = useState<string[]>()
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
  const connecting = admin && (setup || look || query.has('ticket') || query.has('canceled'))
  if (!admin && query.has('id')) return <Dialog size="confirm" onClose={onClose} className="flex flex-col overflow-hidden">
    <Head title="Publish" onClose={onClose} />
    <p className="mx-5 mt-0 mb-2 text-sm text-mute">Only an admin can publish this app. Send them the link.</p>
    <Foot><Button size="block" className="w-auto flex-1" variant="secondary" onClick={onClose}>Close</Button></Foot>
  </Dialog>
  if (!id && !connecting) return null
  if (connecting && (list.data || (query.has('ticket') && !list.error))) {
    return (
      <CloudflareSetup
        id={id}
        base={list.data?.base}
        tokenPage={list.data?.tokenPage}
        ticket={query.get('ticket')}
        canceled={query.get('canceled')}
        look={look}
        onClose={onClose}
        onReady={() => {
          setSetup(false)
          setLook(false)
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
  const lost = !connecting && draft.error instanceof RequestError && [400, 404].includes(draft.error.status)
  return (
    <Dialog size="confirm" dismissable={!sending && !reading} onClose={onClose} onEscape={onClose} className="flex flex-col overflow-hidden">
      <div className="mx-auto mt-2 hidden h-1 w-9 shrink-0 rounded-full bg-mid phone:block" />
      <span role="status" className="sr-only">{app || failed ? '' : 'Loading'}</span>
      {app ? <Publish key={app.release} app={app} picked={picked} setPicked={setPicked} onClose={onClose} onRead={setReading} reconnect={() => setSetup(true)} dress={() => setLook(true)} /> : <>
        <Head app={listed} title={connecting ? 'Cloudflare' : undefined} onClose={onClose} />
        {lost && <p className="mx-5 mt-0 mb-2 text-sm text-mute">This app was deleted, or the link is wrong.</p>}
        {wanted.error && !lost && <ErrorNote className="mx-5 mb-2 w-auto px-0" message={said(wanted.error)} />}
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
            {!lost && <Button size="block" className="w-auto flex-1" disabled={wanted.isFetching} focusableWhenDisabled onClick={() => void wanted.refetch()}>Try again</Button>}
          </> : <Skeleton className="h-10 flex-1 animate-late rounded-lg phone:h-11" />}
        </Foot>
      </>}
    </Dialog>
  )
}

function Head({ app, title, subtitle, onClose }: { app?: TeamApp; title?: string; subtitle?: ReactNode; onClose: () => void }) {
  const by = useAppBy(app)
  const verb = app?.live === app?.version ? 'Access to ' : 'Publish '
  return <div className="flex shrink-0 items-center gap-3 px-5 pt-5 pb-4">
    {app && <AppIcon app={app} className="size-12 rounded-xl text-xl" />}
    <div className="min-w-0 flex-1">
      <DialogTitle className="line-clamp-3 wrap-anywhere">{title ?? (app ? verb + app.title : 'Team app')}</DialogTitle>
      {subtitle ?? (app && <p className="m-0 mt-1 flex items-center gap-1.5 text-caption text-mute">
        {by?.face}
        {by && <span className="-mr-0.5 truncate">{by.name}</span>}
        <span className="shrink-0">{by && '· '}Version {app.version}</span>
      </p>)}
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

function Publish({ app, picked, setPicked, onClose, onRead, reconnect, dress }: { app: Draft; picked?: string[]; setPicked: (emails: string[]) => void; onClose: () => void; onRead: (open: boolean) => void; reconnect: () => void; dress: () => void }) {
  const email = useOwner()
  const path = usePath()
  const who = useWho()
  const client = useQueryClient()
  const [typed, setTyped] = useState('')
  const [left, setLeft] = useState('')
  const watch = ['publish', app.id, app.release]
  const [editing, edit] = useState<string>()
  const original = app.host?.split('.')[0]
  const address = editing === original ? undefined : editing
  const addressed = editing === undefined || ADDRESS.test(editing)
  const destination = address && app.host ? address + app.host.slice(app.host.indexOf('.')) : app.host
  const change = useMutation(publishing({ client, app, address }))
  const last = useMutationState<MutationState<z.infer<typeof result>, Error, string[] | null>>({ filters: { mutationKey: watch }, select: (each) => each.state }).at(-1)
  const cache = client.getMutationCache()
  const forget = useCallback(() => cache.findAll({ mutationKey: ['publish', app.id], status: 'error' }).forEach((old) => cache.remove(old)), [cache, app.id])
  useEffect(() => forget, [forget])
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
  const moving = current && !!(address || (app.publishingHost && app.publishingHost !== app.host))
  const submit = current ? 'Save access' : 'Publish'
  const stopped = app.failed ? `Version ${app.version} didn’t publish. ${app.why ?? 'Try again.'}` : undefined
  const failed = !sending && (last?.error || watching) ? failure({ app, error: last?.error, viewers: last?.variables }) : !sending && stopped
  const error = left && left === typed.trim() ? `${left} isn’t added yet. Pick a name from the list, or clear it.` : failed
  const ended = online ? 'online' : done && 'done'
  const offer = useQuery({ ...signInPage, enabled: !!app.host }).data?.offer
  const box = useEasedHeight<HTMLDivElement>(`${busy || ended} ${!!error} ${!!offer}`)
  const publish = () => {
    setLeft(typed.trim())
    if (!typed.trim()) send(viewers)
  }
  if (busy || online) {
    const host = app.publishingHost ?? destination
    const doing = current ? 'Saving access…' : 'Publishing…'
    const finished = current ? 'Access saved.' : 'Published.'
    const working = moving ? 'Changing address…' : doing
    const success = moving ? 'Address changed.' : finished
    return <div ref={box} className="flex min-h-0 flex-col">
      <Head app={app} title={app.title} onClose={onClose} subtitle={host && <p className="m-0 mt-1 flex items-start gap-1 text-caption text-mute">
        <span className="grid h-lh shrink-0 place-items-center">{ICONS.lock}</span>
        <span className="min-w-0 wrap-anywhere"><Host host={host} /></span>
      </p>} />
      <div className={cn('min-h-0 overflow-y-auto px-5', online ? 'pb-1' : 'pb-5')}>
        <p role="status" className="m-0 flex items-start gap-2 border-t border-hair pt-4 text-sm text-body wrap-anywhere">
          <span aria-hidden className="grid h-lh shrink-0 place-items-center">{online ? <I icon={Tick02Icon} size={16} /> : <Spinner />}</span>
          <span>
            <span className="font-medium text-ink">{online ? success : working}</span>
            {online && ` Only ${who(viewers)} can open it.`}
            {waiting && ' Waiting for the domain and sign-in. You can close this window.'}
          </span>
        </p>
      </div>
      {online && <Foot>
        {host ? <>
          <CopyButton label="Copy link" variant="secondary" size="block" className="w-auto flex-1" text={'https://' + host} />
          <Button size="block" className="w-auto flex-1" href={'https://' + host} target="_blank" rel="noopener noreferrer">Open app</Button>
        </> : <Button size="block" onClick={onClose}>Done</Button>}
      </Foot>}
    </div>
  }
  if (done) return <div ref={box} className="flex min-h-0 flex-col">
    <Head app={app} title={app.title + ' is offline'} onClose={onClose} />
    <p className="m-0 px-5 pb-2 text-sm text-mute">Its saved data stays. When you publish it again, choose who can open it.</p>
    <Foot><Button size="block" autoFocus onClick={onClose}>Done</Button></Foot>
  </div>
  const draftOpen = path === '/apps/' + app.id || path.endsWith('/a/' + app.artifact)
  const chat = routeOf(path)
  const draftPath = chat.page === 'bot' && chat.botId === app.bot ? artifactPath({ botId: app.bot, threadId: chat.threadId ?? app.bot, artifactId: app.artifact }) : '/apps/' + app.id
  return (
    <div ref={box} className="flex min-h-0 flex-col">
      <Head app={app} onClose={onClose} />
      <div className="min-h-0 overflow-y-auto">
        <div className="grid gap-4 px-5 pt-1 pb-2 text-sm">
          {app.note && !current && <p className="m-0 wrap-anywhere"><span className="text-mute">What’s new: </span>{app.note}</p>}
          {app.live && !current && <p className="m-0 text-mute">People see version {app.live} until you publish this one.</p>}
          {!app.host ? <p className="m-0 text-mute">Connect Cloudflare to choose who can open it. Your draft stays private.</p> : <>
            {editing === undefined ? <div className="flex min-w-0 items-center gap-2">
              <Glyph name="cloudflare" size={20} />
              <span className="min-w-0 flex-1 text-caption tracking-tight text-body wrap-anywhere"><Host host={app.host} /></span>
              <Button variant="ghost" size="sm" disabled={sending} aria-label="Edit address" onClick={() => edit(app.suggested ?? original)}>Edit</Button>
              {app.live && <CopyButton label="Copy link" variant="ghost" text={'https://' + app.host} />}
            </div> : <div className="grid gap-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="app-address" className="font-medium">App address</label>
                <Button variant="ghost" size="sm" disabled={sending} onClick={() => edit(undefined)}>Reset</Button>
              </div>
              <div className="flex min-w-0 items-center gap-1">
                <Input id="app-address" autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={63} value={editing} disabled={sending}
                  aria-invalid={!addressed || undefined} onChange={(event) => { forget(); edit(event.target.value.toLowerCase()) }} aria-describedby="app-address-note" />
                <span className="max-w-3/5 shrink-0 text-caption text-mute wrap-anywhere">{app.host.slice(app.host.indexOf('.'))}</span>
              </div>
              <p id="app-address-note" className={cn('m-0 text-caption', addressed ? 'text-mute' : 'text-fail')}>{app.live && addressed ? 'The old link will keep working for the same people.' : 'Use letters, numbers and single hyphens.'}</p>
            </div>}
            {!app.members.length ? <p className="m-0 text-mute">Apps open only for verified emails, and your team has none yet. Sign out, then sign in with an email code or Google.</p>
              : <Viewers members={app.members} value={viewers} onChange={setPicked} typed={typed} onTyped={setTyped} disabled={sending} />}
          </>}
          {offer && <SignInPage codes={!offer.design} disabled={sending} onPress={dress} />}
          {app.server !== null && app.host && <ServerCode id={app.id} title={app.title} keys={app.keys} disabled={sending} />}
          <Code {...app.code} files={app.files} pushed={app.pushed} reconnect={app.code.reconnect ? reconnect : undefined} />
          <div className="-mx-2.5 flex items-center justify-between phone:-mx-3">
            <Review html={app.server === null ? app.html : app.server + '\n\n' + app.html} onRead={onRead} />
            {app.live && <Unpublish title={app.title} keys={app.keys.length > 0} viewers={app.pushed && !current ? [] : app.viewers} disabled={sending} onConfirm={() => send(null)}>{sending ? 'Unpublishing…' : 'Unpublish'}</Unpublish>}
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
        {!current && !draftOpen && <Button size="block" className="w-auto flex-1" variant="secondary" onClick={() => navigate(draftPath, true)}>Open draft</Button>}
        {!app.host && <Button size="block" className="w-auto flex-[2]" onClick={reconnect}>Connect Cloudflare</Button>}
        {app.host && error === CHANGED && <Button size="block" className="w-auto flex-[2]" onClick={() => void client.resetQueries({ queryKey: ['team-app', app.id] })}>Load latest</Button>}
        {app.host && error !== CHANGED && <Button size="block" className="w-auto flex-[2]" variant="default" disabled={!viewers.length || viewers.length > 50 || sending || !addressed} onClick={publish}>{moving ? 'Change address' : submit}</Button>}
      </Foot>
    </div>
  )
}

function Review({ html, onRead }: { html: string; onRead: (open: boolean) => void }) {
  const phone = useMedia(PHONE)
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const code = <pre tabIndex={0} role="region" aria-label="App code" className="m-0 max-h-64 overflow-auto rounded-lg border border-transparent p-3 text-xs break-all whitespace-pre-wrap outline-none focus-visible:border-ink phone:max-h-none phone:min-h-0 phone:flex-1 phone:px-4">{html}</pre>
  if (phone) return <>
    <Button variant="ghost" size="sm" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>Review code{ICONS.chevd}</Button>
    {open && <Dialog size="full" nested label="Review code" onClose={close} className="flex-col">
      <PhoneHeader title="Review code" label="Review code" onClose={close} />
      {code}
    </Dialog>}
  </>
  return <Popover onOpenChange={onRead}>
    <PopoverTrigger render={<Button variant="ghost" size="sm" />}>Review code{ICONS.chevd}</PopoverTrigger>
    <PopoverContent align="start" aria-label="Review code" className="w-105 max-w-none p-0">{code}</PopoverContent>
  </Popover>
}

function ServerCode({ id, title, keys, disabled }: { id: string; title: string; keys: string[]; disabled: boolean }) {
  const client = useQueryClient()
  const [adding, setAdding] = useState(false)
  const save = useMutation({
    gcTime: 0,
    mutationFn: ({ name, value }: { name: string; value: string }) => request({ schema: keysSaved, method: 'POST', path: `${root}/${id}/server-keys`, body: { name: name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_'), value } }),
    onSuccess: ({ keys: saved }) => {
      client.setQueryData<Draft>(['team-app', id], (data) => data && { ...data, keys: saved })
      setAdding(false)
    },
  })
  return <div className="grid min-w-0 gap-2">
    <div className="flex min-w-0 items-center gap-1.5">
      <span className="min-w-0 flex-1 font-medium">Works on its own</span>
      <Button variant="ghost" size="sm" className="-mr-2.5 phone:-mr-3" disabled={disabled || save.isPending} aria-expanded={adding} aria-label={adding ? 'Close the key form' : `Add key to ${title}`} onClick={() => { setAdding(!adding); save.reset() }}>{adding ? 'Close' : 'Add key'}</Button>
    </div>
    <p className="m-0 text-caption text-mute">It can run when nobody has it open, contact any website and use its keys. Publish it only if you trust what it does.</p>
    {keys.length > 0 && <p className="m-0 text-caption text-body wrap-anywhere">Keys: {keys.join(', ')}</p>}
    {adding && <form className="grid gap-3" onSubmit={(event) => {
      const value = formValues(event)
      save.mutate({ name: value('name'), value: value('value') })
    }}>
      <Field label="Name">{(control) => <Input {...control} name="name" autoFocus required maxLength={40} autoComplete="off" autoCapitalize="characters" spellCheck={false} />}</Field>
      <Field label="Key" error={save.error ? said(save.error) : undefined}>{(control) => <Input {...control} name="value" type="password" required maxLength={4000} autoComplete="off" />}</Field>
      <Button type="submit" size="sm" variant="secondary" className="justify-self-end" disabled={save.isPending}>Save key</Button>
    </form>}
  </div>
}

function Unpublish({ title, keys, viewers, disabled, onConfirm, children }: { title: string; keys: boolean; viewers: string[]; disabled: boolean; onConfirm: () => void; children: ReactNode }) {
  const [asking, setAsking] = useState(false)
  const who = useWho()
  return <>
    <Button size="sm" variant="destructive-ghost" disabled={disabled} focusableWhenDisabled onClick={() => setAsking(true)}>{children}</Button>
    <ConfirmDialog open={asking} onOpenChange={setAsking} question={`Unpublish ${title}?`} detail={`It stops working right away for ${who(viewers)}. Its saved data stays.${keys ? ' Its keys are deleted, so add them again if you publish it later.' : ''}`} action="Unpublish" onConfirm={onConfirm} />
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

function SignInPage({ codes, disabled, onPress }: { codes: boolean; disabled: boolean; onPress: () => void }) {
  return <div className="grid min-w-0 gap-0.5">
    <div className="flex min-w-0 items-center gap-1.5">
      <span className="min-w-0 flex-1 font-medium">Sign-in page</span>
      <Button variant="ghost" size="sm" className="-mr-2.5 phone:-mr-3" disabled={disabled} onClick={onPress}>{codes ? 'Add email codes' : 'Add your logo'}</Button>
    </div>
    <p className="m-0 text-caption text-mute">{codes ? 'People can’t sign in with an email code yet.' : 'It shows Cloudflare’s name now, not your team’s.'}</p>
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

function Viewers({ members, value, onChange, typed, onTyped, disabled }: { members: string[]; value: string[]; onChange: (emails: string[]) => void; typed: string; onTyped: (text: string) => void; disabled: boolean }) {
  const phone = useMedia(PHONE)
  const ways = useQuery(signInPage).data?.ways
  const how = ways?.length ? ', with ' + new Intl.ListFormat('en', { type: 'disjunction' }).format(ways) : ''
  const name = useNames()
  const all = members.length > 1 && members.every((email) => value.includes(email)) ? ' People who join the team later aren’t added.' : ''
  const only = value.length < 50 ? 'Only these people can sign in' + how + '.' + all : 'Up to 50 people.'
  return <div className="grid min-w-0 gap-2">
    <div className="flex min-h-7 items-center justify-between">
      <span className="font-medium">Share with</span>
      {members.length <= 50 && members.some((email) => !value.includes(email)) && <Button variant="ghost" size="sm" className="-mr-2.5 phone:-mr-3" disabled={disabled} onClick={() => onChange(members)}>Add everyone</Button>}
    </div>
    <Combobox multiple autoHighlight items={members} value={value} disabled={disabled} inputValue={typed}
      onInputValueChange={(text, details) => { if (details.reason === 'input-change' || details.reason === 'item-press' || details.isItemPress) onTyped(text) }}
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
        <ComboboxEmpty><div className="p-2 text-mute">Nobody on your team matches. Invite them in Settings › People first.</div></ComboboxEmpty>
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
