import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { ArrowDown01Icon, Cancel01Icon, Copy01Icon, Delete02Icon, Download04Icon, LinkSquare02Icon, MoreHorizontalIcon, Share03Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { AppNote, AppTitle, LiveLink, ManageApp, useAppCard } from '@/components/team-app-card'
import { useAppForPage, useTeamApps, type TeamApp } from '@/db/team-apps'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PhoneHeader } from '@/components/push-list'
import { Dialog } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Choice, MenuCard } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { CopyButton, useCopy } from '@/components/copy-button'
import { ConfirmPills, useConfirming } from '@/components/confirm-button'
import { LoadError } from '@/components/error-note'
import { PersonFace } from '@/components/person-face'
import { I } from '@/components/ui/icon'
import { Spinner } from '@/components/ui/spinner'
import { type PaneProps } from '@/components/split-panel'
import { PaneBar, PaneHead } from '@/components/window'
import { Face } from '@/components/bot-face'
import { usePeople } from '@/db/people'
import { PHONE, useMedia } from '@/lib/media'
import { request, RequestError } from '@/lib/api-client'
import { openhut } from '@/lib/openhut'
import { ago, personName, sizeOf } from '@/lib/format'
import { useHash, useOpen } from '@/lib/router'
import { Feedback } from '@/components/feedback'
import { Pdf } from '@/components/pdf'
import { isText, MAX_TEXT, TextView } from '@/components/text-view'
import { cn } from '@/lib/utils'
import { ACCESS_WORD, ArtifactView, keptSrc, personNamed, titleParts, type ArtifactAccess, type ShownSrc } from '@/features/artifacts/artifact'
import { ACCESS_ICON, artifactKey, artifactQuery, KindTile } from '@/features/artifacts/artifact-card'
import { withBase } from '@/lib/base'

export const NotesMarkdown = createContext<ComponentType<{ text: string }>>(({ text }) => <p className="m-0 whitespace-pre-wrap">{text}</p>)

const NOTE: Record<ArtifactAccess, string> = {
  private: 'Only the people above can open it.',
  team: 'Anyone in your team can view it.',
  link: 'Anyone with the link can view it. No sign-in.',
}

export function ArtifactPane({ bot, artifactId, sheet, still, enlarged, onEnlarge, onClose }: { bot: Bot; artifactId: string } & PaneProps) {
  const view = useQuery({ ...artifactQuery(artifactId), refetchInterval: (query) => query.state.data?.canManage && query.state.data.kind === 'page' ? 15_000 : false })
  const [picked, setPicked] = useState<number>()
  const { copy, feedback } = useCopy('Link copied')
  const client = useQueryClient()
  const { confirming, setConfirming, box } = useConfirming()
  const remove = useMutation({
    mutationFn: () => request({ schema: z.null(), path: `/api/artifacts/${encodeURIComponent(artifactId)}`, method: 'DELETE' }),
    onSuccess: () => { client.removeQueries({ queryKey: artifactKey(artifactId) }); onClose() },
  })
  const latest = useTeamApps(view.data?.kind === 'page').isLoading ? undefined : view.data
  const old = latest?.versions?.find((version) => version.ver === picked && version.ver !== latest.ver)
  const data = latest && old ? { ...latest, src: old.src, ver: old.ver, title: old.title } : latest
  const gone = view.error instanceof RequestError && view.error.status === 404
  const phone = useMedia(PHONE)
  const compact = phone && sheet && data
  const confirmingInSheet = confirming && sheet
  const app = useAppForPage(!view.data || view.data.kind === 'page' ? artifactId : undefined)
  const chatCovered = !!useOpen() || sheet || enlarged
  if (app) return <div className="@container flex min-h-0 w-full flex-1 flex-col bg-card phone:bg-canvas">
    {chatCovered && <title>{`${app.title} · OpenHut`}</title>}
    <PaneHead sheet={sheet} enlarged={enlarged} onEnlarge={onEnlarge} onClose={onClose} title={<AppTitle app={app} />}><AppTools app={app} old={old && (() => setPicked(undefined))}>{latest && data && <VersionMenu view={latest} live={app.live} shown={data.ver} onPick={setPicked} />}</AppTools></PaneHead>
    <p className={phone ? 'm-0 border-b border-hair px-4 pb-2 text-center' : 'sr-only'}><AppNote app={app} /></p>
    <div className={cn('min-h-0 flex-1', still && 'pointer-events-none')}>{data ? <AppFrame view={data} /> : <PageLoading of={view} />}</div>
  </div>
  const own = confirming
    ? <ConfirmPills box={box} question="Delete for everyone?" action="Delete" danger busy={remove.isPending} onCancel={() => setConfirming(false)} onConfirm={() => remove.mutate()} />
    : <>
      {data?.canManage && <SharePopover key={`share:${data.id}`} bot={bot} view={data} icon />}
      {data && <MoreMenu key={`more:${data.id}`} view={data} onCopy={copy} onDelete={() => setConfirming(true)} />}
    </>
  return <div className="flex min-h-0 w-full flex-1 flex-col bg-card phone:bg-canvas">
    <PaneHead sheet={sheet} enlarged={enlarged} onEnlarge={data ? onEnlarge : undefined} onClose={onClose} title={<>{data && !sheet && <KindTile kind={data.kind} title={data.title} small />}
      <span className="min-w-0 text-caption font-medium phone:text-[16px]">
        {data && <CompactTitle title={data.title} />}
        {compact && <span className="block truncate text-xs font-normal text-mute">{ACCESS_WORD[data.access]}</span>}
      </span></>}>
      {compact && !confirming && <span className="float flex shrink-0 items-center rounded-full bg-card">{latest && <VersionMenu view={latest} shown={data.ver} onPick={setPicked} />}{own}</span>}
    </PaneHead>
    {confirmingInSheet && <div className="flex justify-center border-b border-hair px-2 py-2 [&_span]:whitespace-normal">{own}</div>}
    {!compact && !confirmingInSheet && data && <PaneBar>
      <Badge variant="secondary"><I icon={ACCESS_ICON[data.access]} size={11} />{ACCESS_WORD[data.access]}</Badge>
      {latest && <VersionMenu view={latest} shown={data.ver} onPick={setPicked} />}
      <span className="flex-1" />
      {own}
    </PaneBar>}
    {feedback}
    <Feedback className="px-3 py-2" error={remove.error} message="Couldn’t delete this file. Check whether it’s still available and try again." />
    <div className={cn('relative min-h-0 flex-1 overflow-hidden', still && 'pointer-events-none')}>
      {phone && (data?.kind === 'page' || data?.kind === 'pdf') && <div aria-hidden className="absolute inset-y-0 left-0 z-10 w-5 touch-pan-x" />}
      {data ? <Viewer view={data} /> : <div className="grid size-full place-items-center">{gone ? <p className="m-0 p-6 text-center text-mute">This was deleted, or you can’t open it.</p> : <PageLoading of={view} />}</div>}
    </div>
  </div>
}

const Asked = z.object({ openhut: z.literal('live-data'), id: z.number(), path: z.string() })
const LiveData = z.object({ status: z.number(), text: z.string() })

function useLiveData(artifact: string, frame: () => HTMLIFrameElement | null | undefined) {
  const from = useRef(frame)
  from.current = frame
  useEffect(() => {
    const answer = async (event: MessageEvent) => {
      const page = from.current()?.contentWindow
      const asked = z.safeParse(Asked, event.data).data
      if (!page || event.source !== page || !asked) return
      const said = await request({ schema: LiveData, path: `/api/team-apps/live-data?${new URLSearchParams({ artifact, path: asked.path })}` })
        .catch((error: Error) => ({ status: error instanceof RequestError ? error.status : 503, text: JSON.stringify({ error: error.message }) }))
      page.postMessage({ openhut: 'live-data', id: asked.id, type: 'application/json', ...said }, '*')
    }
    addEventListener('message', answer)
    return () => removeEventListener('message', answer)
  }, [artifact])
}

const SANDBOX = 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals'
const fileOf = (src: string) => src.split(/[?#]/, 1)[0]!
const FRAME = 'block size-full border-0 bg-card'

export function Viewer({ view }: { view: Pick<ArtifactView, 'id' | 'kind' | 'src' | 'title'> & { ver?: number; size?: number } }) {
  const kept = useRef<ShownSrc>(undefined)
  const page = useRef<HTMLIFrameElement>(null)
  useLiveData(view.id, () => page.current)
  kept.current = keptSrc({ kept: kept.current, key: `${view.id}:${view.ver ?? ''}`, src: withBase(view.src), now: Date.now() })
  const src = kept.current.src
  const hash = useHash()
  switch (view.kind) {
    case 'page': return <iframe key={src} ref={page} title={view.title} src={src + hash} sandbox={SANDBOX} referrerPolicy="no-referrer" className={FRAME} />
    case 'pdf': return <Pdf key={src} title={view.title} src={src + hash} />
    case 'image': return <Picture key={src} src={src} title={view.title} />
    case 'md': return <Notes src={src} />
    case 'file': return isText(fileOf(src)) ? <Words src={src} /> : <div className="flex size-full flex-col items-center justify-center gap-3 p-6 text-center">
      <KindTile kind="file" title={fileOf(src)} large />
      <div className="flex flex-col gap-0.5">
        <span className="text-base break-all text-ink">{view.title}</span>
        {view.size !== undefined && <span className="text-caption text-mute">{sizeOf(view.size)}</span>}
      </div>
      <Button variant="secondary" href={src} download={view.title}>Download</Button>
    </div>
  }
}

function Picture({ src, title }: { src: string; title: string }) {
  const [error, setError] = useState<Error | null>(null)
  return <div className="grid size-full place-items-center overflow-auto p-4">
    {error ? <LoadError of={{ error, isFetching: false, refetch: () => setError(null) }} />
      : <img src={src} alt={title} onError={() => setError(new Error('This picture didn’t load. Try again.'))} className="max-h-full max-w-full rounded-lg object-contain" />}
  </div>
}

const useWords = (src: string) => useQuery({ queryKey: ['artifact-text', src], queryFn: async () => {
  const response = await openhut.fetch({ path: src })
  if (!response.ok) throw new Error('This didn’t load. Try again.')
  return response.text()
} })

function Words({ src }: { src: string }) {
  const text = useWords(src)
  return <div className="size-full overflow-auto">
    {text.data !== undefined ? <TextView name={fileOf(src)} text={text.data.slice(0, MAX_TEXT)} cut={text.data.length > MAX_TEXT} /> : <PageLoading of={text} />}
  </div>
}

function Notes({ src }: { src: string }) {
  const ChatMarkdown = useContext(NotesMarkdown)
  const text = useWords(src)
  return <div className="size-full overflow-auto px-7 py-6 phone:px-4 phone:pt-1">
    {text.data !== undefined ? <div className="mx-auto max-w-[720px]"><ChatMarkdown text={text.data} /></div> : <PageLoading of={text} />}
  </div>
}

function VersionMenu({ view, live, shown, onPick }: { view: ArtifactView; live?: number | null; shown: number; onPick: (ver: number | undefined) => void }) {
  if (!view.versions || view.versions.length < 2) return null
  return <DropdownMenu>
    <DropdownMenuTrigger render={<Button variant="ghost" size="sm" />} aria-label="Versions">v{shown}{shown !== view.ver && ` of ${view.ver}`}<I icon={ArrowDown01Icon} size={12} /></DropdownMenuTrigger>
    <MenuCard label="Versions" className="w-72 max-w-72">
      {view.versions.map((version) => <Choice key={version.ver} name={`v${version.ver} · ${version.note || version.title}`} detail={[version.ver === view.ver ? 'Latest' : ago(version.createdAt), ...version.ver === live ? ['Live'] : []].join(' · ')} selected={version.ver === shown} onClick={() => onPick(version.ver === view.ver ? undefined : version.ver)} />)}
    </MenuCard>
  </DropdownMenu>
}

function MoreMenu({ view, onDelete, onCopy }: { view: ArtifactView; onDelete: () => void; onCopy: (text: string) => Promise<boolean> }) {
  const link = view.shareUrl ? `${location.origin}${withBase(view.shareUrl)}` : location.href
  return <DropdownMenu>
    <DropdownMenuTrigger render={<Button variant="ghost" size="icon" />} aria-label="More" title="More"><I icon={MoreHorizontalIcon} size={16} /></DropdownMenuTrigger>
    <MenuCard label="More" row>
      {view.kind === 'file'
        ? <DropdownMenuItem render={<a href={withBase(view.src)} download={view.title} />}><I icon={Download04Icon} />Download</DropdownMenuItem>
        : <DropdownMenuItem onClick={() => window.open(withBase(view.src), '_blank', 'noopener')}><I icon={LinkSquare02Icon} />Open in new tab</DropdownMenuItem>}
      <DropdownMenuItem onClick={() => void onCopy(link)}><I icon={Copy01Icon} />Copy link</DropdownMenuItem>
      {view.canManage && <>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onDelete}><I icon={Delete02Icon} />Delete</DropdownMenuItem>
      </>}
    </MenuCard>
  </DropdownMenu>
}

function SharePopover({ bot, view, icon }: { bot: Bot; view: ArtifactView; icon?: boolean }) {
  const client = useQueryClient()
  const team = usePeople().data
  const people = team ?? []
  const [missing, setMissing] = useState<string>()
  const path = `/api/artifacts/${encodeURIComponent(view.id)}`
  const save = (next: ArtifactView) => client.setQueryData(artifactKey(view.id), next)
  const update = useMutation({ mutationFn: (body: { access?: ArtifactAccess; add?: string[]; remove?: string[] }) => request({ schema: ArtifactView, path, method: 'PATCH', body }), onSuccess: save })
  const reset = useMutation({ mutationFn: () => request({ schema: ArtifactView, path: `${path}/links`, method: 'POST' }), onSuccess: save })
  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const field = event.currentTarget.elements.namedItem('person')
    if (!(field instanceof HTMLInputElement)) return
    const typed = field.value.trim()
    if (!typed || update.isPending) return
    const found = personNamed({ typed, people })
    if ('problem' in found) return setMissing(found.problem)
    setMissing(undefined)
    update.mutate({ add: [found.email] }, { onSuccess: () => { if (field.value.trim() === typed) field.value = '' } })
  }
  const nameOf = (email: string) => people.find((person) => person.email === email)?.name ?? personName(email)
  const shown = view.shareUrl && `${location.host}${withBase(view.shareUrl)}`
  const phone = useMedia(PHONE)
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const content = <>
    <span className="text-xs text-mute">People with access</span>
    <form onSubmit={add} className="flex flex-col gap-1">
      <Input name="person" aria-label="Add people by name or email" placeholder="Add people by name or email" autoComplete="off" className="border-0 bg-sidebar px-2.5 text-caption phone:h-11" />
      {missing && <span role="alert" className="text-xs text-fail">{missing}</span>}
    </form>
    <div className="flex min-h-9 items-center gap-2.5">
      <Face bot={bot} size={28} />
      <span className="flex min-w-0 flex-1 flex-col leading-[1.3]"><span className="wrap-anywhere">Everyone who can use {bot.name}</span><small className="text-xs text-mute">From the bot’s access</small></span>
      <span className="text-xs text-mute">Owners</span>
    </div>
    {view.people.map((email) => <div key={email} className="flex min-h-9 items-center gap-2.5">
      <PersonFace name={nameOf(email)} email={email} size={28} />
      <span className="flex min-w-0 flex-1 flex-col leading-[1.3]"><span className="truncate">{nameOf(email)}</span><small className="truncate text-xs text-mute">{email}</small></span>
      <span className="shrink-0 text-xs text-mute">{team && !team.some((person) => person.email.toLowerCase() === email) ? 'Not in your team' : 'Can view'}</span>
      <Button variant="ghost" size="icon-sm" aria-label={`Remove ${email}`} title="Remove" disabled={update.isPending} onClick={() => update.mutate({ remove: [email] })}><I icon={Cancel01Icon} size={14} /></Button>
    </div>)}
    <div role="separator" className="my-0.5 h-px bg-hair" />
    <span className="text-xs text-mute">General access</span>
    <ToggleGroup disabled={update.isPending || reset.isPending} variant="segmented" value={view.access} onPick={(access) => update.mutate({ access: access as ArtifactAccess })} aria-label="General access" className="grid grid-cols-3 rounded-[10px] p-[3px]">
      {(['private', 'team', 'link'] as const).map((access) => <ToggleGroupItem key={access} value={access} className="h-[30px] justify-center rounded-lg px-1 text-center text-caption leading-tight whitespace-normal phone:h-11">{ACCESS_WORD[access]}</ToggleGroupItem>)}
    </ToggleGroup>
    <span className="text-caption text-mute">{NOTE[view.access]}</span>
    <Feedback error={update.error} message={update.error?.message} />
    <Feedback error={reset.error} message="Couldn’t confirm the reset. Refresh and check the link before sharing." />
    {view.shareUrl && <>
      <div className="flex items-center gap-1.5">
        <span className="flex h-8 min-w-0 flex-1 items-center truncate rounded-lg bg-sidebar px-2.5 font-mono text-xs text-body">{shown}</span>
        <CopyButton text={`${location.origin}${withBase(view.shareUrl)}`} label="Copy" size="default" />
      </div>
      <Button variant="link" className="self-start" disabled={reset.isPending || update.isPending} onClick={() => reset.mutate()}>Reset link</Button>
      <Feedback message={reset.isSuccess && 'This is a new link. The old one no longer works.'} />
    </>}
  </>
  if (phone) return <>
    <Button size="icon" variant="ghost" aria-label="Share" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}><I icon={Share03Icon} size={16} /></Button>
    {open && <Dialog size="full" nested label="Share" onClose={close} className="flex-col">
      <PhoneHeader label="Share" title="Share" onClose={close} />
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-4 pb-4 text-sm [&>*]:shrink-0">{content}</div>
    </Dialog>}
  </>
  return <Popover>
    <PopoverTrigger render={<Button variant="ghost" size={icon ? 'icon' : 'default'} />} aria-label="Share" title={icon ? 'Share' : undefined}><I icon={Share03Icon} size={16} />{!icon && 'Share'}</PopoverTrigger>
    <PopoverContent className="w-80">{content}</PopoverContent>
  </Popover>
}

function CompactTitle({ title }: { title: string }) {
  const { start, end } = titleParts(title)
  return <span className="flex" title={title}><span className="truncate">{start}</span>{end && <span className="shrink-0">{end}</span>}</span>
}

export function RunningApp({ artifactId }: { artifactId: string }) {
  const view = useQuery(artifactQuery(artifactId))
  return view.data ? <AppFrame view={view.data} /> : <PageLoading of={view} />
}

function PageLoading({ of }: { of: { error: Error | null; isFetching: boolean; refetch: () => unknown } }) {
  return <div className="grid size-full place-items-center">{of.error ? <LoadError of={of} /> : <Spinner className="animate-late" />}</div>
}

function AppTools({ app, old, children }: { app: TeamApp; old?: () => void; children: ReactNode }) {
  const { url } = useAppCard(app)
  return <span className="flex items-center gap-1.5">{children}<span className="contents @max-[560px]:hidden"><LiveLink url={url} /></span>{old ? <Button size="sm" variant="secondary" onClick={old}>Show latest</Button> : <ManageApp app={app} variant={url && app.live === app.version ? 'secondary' : 'default'} />}</span>
}

type Running = { id: string; frame: HTMLIFrameElement; shown?: ShownSrc; hash?: string }

const PARK_MS = 1000
let parked: Running | undefined
let dropping: ReturnType<typeof setTimeout> | undefined

function drop() {
  clearTimeout(dropping)
  parked?.frame.remove()
  parked = undefined
}

function started(id: string): Running {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', SANDBOX)
  frame.referrerPolicy = 'no-referrer'
  frame.className = FRAME
  return { id, frame }
}

function move({ frame, to }: { frame: HTMLIFrameElement; to: HTMLElement }) {
  try { to.moveBefore(frame, null) } catch { to.append(frame) }
}

function AppFrame({ view }: { view: ArtifactView }) {
  const host = useRef<HTMLDivElement>(null)
  const running = useRef<Running>(undefined)
  const hash = useHash()
  useLiveData(view.id, () => running.current?.frame)
  useLayoutEffect(() => {
    if (!host.current) return
    const app = parked?.id === view.id ? parked : started(view.id)
    if (app === parked) parked = undefined
    running.current = app
    move({ frame: app.frame, to: host.current })
    return () => {
      drop()
      if (typeof document.body.moveBefore !== 'function') return app.frame.remove()
      move({ frame: app.frame, to: document.body })
      app.frame.hidden = true
      parked = app
      dropping = setTimeout(drop, PARK_MS)
    }
  }, [view.id])
  useLayoutEffect(() => {
    const app = running.current
    if (!app) return
    const shown = keptSrc({ kept: app.shown, key: `${view.id}:${view.ver}`, src: withBase(view.src), now: Date.now() })
    app.frame.hidden = false
    app.frame.title = view.title
    if (shown.src !== app.shown?.src) {
      const { frame } = app.shown ? started(view.id) : app
      frame.title = view.title
      frame.src = shown.src + hash
      if (frame !== app.frame) app.frame.replaceWith(frame)
      app.frame = frame
    } else if (hash && hash !== app.hash) app.frame.src = shown.src + hash
    app.shown = shown
    app.hash = hash
  })
  return <div ref={host} className="size-full" />
}
