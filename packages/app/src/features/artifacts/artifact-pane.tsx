import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type CSSProperties, type FormEvent, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref, type WheelEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { ArrowDown01Icon, Cancel01Icon, Copy01Icon, Delete02Icon, LinkSquare02Icon, MoreHorizontalIcon, Share03Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { PhoneHeader } from '@/components/push-list'
import { Dialog } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { CopyButton, useCopy } from '@/components/copy-button'
import { ConfirmPills, useConfirming } from '@/components/confirm-button'
import { ErrorNote } from '@/components/error-note'
import { PersonFace } from '@/components/custom/person-face'
import { Choice, I, MenuCard, PaneBar, PaneHead } from '@/components/kit'
import { Face } from '@/components/bot-face'
import { usePeople } from '@/lib/queries/people'
import { PHONE, useMedia } from '@/lib/media'
import { request, RequestError } from '@/lib/api-client'
import { openhut } from '@/lib/openhut'
import { ago, personName, sizeOf } from '@/lib/format'
import { Feedback } from '@/components/feedback'
import { cn } from '@/lib/utils'
import { ACCESS_WORD, ArtifactView, DOCK_FROM, keptSrc, paneWidth, titleParts, type ArtifactAccess, type ShownSrc } from '@/features/artifacts/artifact'
import { ACCESS_ICON, artifactKey, fetchArtifact, KindTile, kindIcon, retryUnlessGone } from '@/features/artifacts/artifact-card'
import { withBase } from '@/lib/base'
import { awakeLive, LiveBar } from '@/features/artifacts/live-bar'

export const NotesMarkdown = createContext<ComponentType<{ text: string }>>(({ text }) => <p className="m-0 whitespace-pre-wrap">{text}</p>)

const SPLIT_KEY = 'openhut.artifactSplit'
const STEP = 24
const HEAD_ICON = 'grid size-8 phone:size-11 shrink-0 place-items-center rounded-lg border-0 bg-transparent p-0 text-ink hover:bg-soft data-popup-open:bg-soft'
const NOTE: Record<ArtifactAccess, string> = {
  private: 'Only the people above can open it.',
  team: 'Anyone in your team can view it.',
  link: 'Anyone with the link can view it. No sign-in.',
}

export type PaneProps = { sheet?: boolean; still?: boolean; enlarged?: boolean; tabs?: ReactNode; onEnlarge?: (enlarged: boolean) => void; onClose: () => void }
export type SplitTab = { id: string; icon?: ReactNode; label?: string; badge?: ReactNode }

// pane: something other than an artifact shown in the same dock, like a file from the bot's home.
export function ArtifactDock({ onSheet, bot, artifactId, row, enlarged, closing = false, instant = false, tabs, pane, onEnlarge, onClose }: { onSheet?: (sheet: boolean) => void; bot: Bot; artifactId: string; row: HTMLElement | null; enlarged: boolean; closing?: boolean; instant?: boolean; tabs?: ReactNode; pane?: (props: PaneProps) => ReactNode; onEnlarge: (enlarged: boolean) => void; onClose: () => void }) {
  const shown = (given: PaneProps) => {
    const props = given.sheet ? given : { ...given, tabs }
    return pane ? pane(props) : <ArtifactPane key={artifactId} bot={bot} artifactId={artifactId} {...props} />
  }
  const phone = useMedia(PHONE)
  const narrow = useMedia('(max-width: 900px)')
  const split = useSplit(row, closing || enlarged || phone || narrow)
  const sheet = split.total > 0 && (phone || narrow || split.total < DOCK_FROM)
  useLayoutEffect(() => {
    onSheet?.(sheet)
    return () => onSheet?.(false)
  }, [sheet, onSheet])
  useEffect(() => { if (sheet) onEnlarge(false) }, [sheet, onEnlarge])
  if (!split.total) return null
  if (sheet && closing) return null
  if (sheet) return <Dialog size="full" className={narrow && !phone ? 'm-0 h-dvh max-h-dvh w-screen rounded-none' : undefined} label="Artifact" onClose={onClose}>
    {shown({ sheet: true, onClose })}
  </Dialog>
  return <SplitPane split={split} label="Artifact" full={enlarged} closing={closing} instant={instant}>{(still) => shown({ still, enlarged, onEnlarge, onClose })}</SplitPane>
}

// full: enlarged over the chat, the same tree so what's inside isn't remounted.
export function SplitPane({ split, label, full, closing, instant, children }: { split: ReturnType<typeof useSplit>; label: string; full: boolean; closing: boolean; instant: boolean; children: (still: boolean) => ReactNode }) {
  const width = paneWidth({ total: split.total, fraction: split.fraction })
  // The split keeps its final dimensions through close and reversal. Only the
  // reveal changes per frame. CSS reverses from the current clip automatically.
  const reveal = !split.dragging && (!instant || closing)
  return <>
    <div role="separator" inert={closing} hidden={full} aria-orientation="vertical" aria-label="Resize" aria-valuenow={Math.round(width / split.total * 100)} tabIndex={0} data-dragging={split.dragging || undefined}
      className="group/divider relative z-10 -mx-1 w-[9px] shrink-0 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1 after:w-px after:bg-hair after:transition-[background,width,left] hover:after:left-[3.5px] hover:after:w-0.5 hover:after:bg-mid focus-visible:after:left-[3.5px] focus-visible:after:w-0.5 focus-visible:after:bg-ink data-dragging:after:left-[3.5px] data-dragging:after:w-0.5 data-dragging:after:bg-ink"
      {...split.handlers(width)}>
      {split.dragging && <span className="pointer-events-none absolute top-1/2 left-1/2 z-10 -translate-1/2 rounded-md bg-ink px-1.5 py-0.5 font-mono text-xs whitespace-nowrap text-card">{width} px</span>}
    </div>
    <section inert={closing} aria-label={label} className={cn('flex overflow-hidden bg-card',
      reveal && 'transition-[clip-path] duration-200 ease-out motion-reduce:transition-none starting:[clip-path:inset(0_0_0_100%)]',
      closing ? 'duration-150 [clip-path:inset(0_0_0_100%)]' : '[clip-path:inset(0)]',
      full ? 'min-w-0 flex-1' : 'w-(--pw) shrink-0')} style={{ '--pw': `${width}px` } as CSSProperties}>
      <div className={cn('flex flex-col', full ? 'min-w-0 flex-1' : 'w-(--pw) shrink-0')}>{children(split.dragging)}</div>
    </section>
  </>
}

function useSplit(row: HTMLElement | null, suspended: boolean) {
  const [total, setTotal] = useState(0)
  const [fraction, setFraction] = useState(savedFraction)
  const [drag, setDrag] = useState<{ x: number; width: number }>()
  const capture = useRef<{ element: HTMLElement; id: number }>(undefined)
  const release = () => {
    const held = capture.current
    capture.current = undefined
    if (held?.element.hasPointerCapture(held.id)) held.element.releasePointerCapture(held.id)
  }
  useLayoutEffect(() => release, [])
  useLayoutEffect(() => {
    if (!row) return
    setTotal(row.getBoundingClientRect().width)
    const observer = new ResizeObserver(([entry]) => { if (entry) setTotal(entry.contentRect.width) })
    observer.observe(row)
    return () => observer.disconnect()
  }, [row])
  useLayoutEffect(() => { if (suspended || total < DOCK_FROM) { release(); setDrag(undefined) } }, [suspended, total])
  const set = (width: number, save = true) => {
    const next = paneWidth({ total, fraction: width / total }) / total
    setFraction(next)
    if (save) saveFraction(next)
    return next
  }
  const handlers = (width: number) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button || suspended || capture.current) return
      capture.current = { element: event.currentTarget, id: event.pointerId }
      event.currentTarget.setPointerCapture(event.pointerId)
      setDrag({ x: event.clientX, width })
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (drag && event.currentTarget.hasPointerCapture(event.pointerId)) set(drag.width - (event.clientX - drag.x), false)
    },
    onPointerUp: () => { setDrag(undefined); saveFraction(fraction) },
    onPointerCancel: () => { setDrag(undefined); saveFraction(fraction) },
    onLostPointerCapture: () => { capture.current = undefined; setDrag(undefined) },
    onDoubleClick: () => set(total / 2),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      set(width + (event.key === 'ArrowLeft' ? STEP : -STEP))
    },
  })
  return { total, fraction, dragging: !!drag, handlers }
}

function savedFraction() {
  try {
    const saved = Number(localStorage.getItem(SPLIT_KEY))
    return saved > 0 && saved < 1 ? saved : 0.5
  } catch { return 0.5 }
}

function saveFraction(fraction: number) {
  try { localStorage.setItem(SPLIT_KEY, String(fraction)) } catch { return }
}

function ArtifactPane({ bot, artifactId, sheet, still, enlarged, tabs, onEnlarge, onClose }: { bot: Bot; artifactId: string } & PaneProps) {
  const view = useQuery({ queryKey: artifactKey(artifactId), queryFn: () => fetchArtifact(artifactId), retry: retryUnlessGone, refetchInterval: (query) => query.state.data?.canManage && query.state.data.kind === 'page' ? 15_000 : false })
  const [reloads, setReloads] = useState(0)
  const [picked, setPicked] = useState<number>()
  const { copy, feedback } = useCopy('Link copied')
  const client = useQueryClient()
  const { confirming, setConfirming, box } = useConfirming()
  const remove = useMutation({
    mutationFn: () => request({ schema: z.null(), path: `/api/artifacts/${encodeURIComponent(artifactId)}`, method: 'DELETE' }),
    onSuccess: () => { client.removeQueries({ queryKey: artifactKey(artifactId) }); onClose() },
  })
  const latest = view.data
  const old = latest?.versions?.find((version) => version.ver === picked && version.ver !== latest.ver)
  const data = latest && old ? { ...latest, src: old.src, ver: old.ver, title: old.title } : latest
  const live = data && awakeLive(data)
  const gone = view.error instanceof RequestError && view.error.status === 404
  const phone = useMedia(PHONE)
  const compact = phone && sheet && data
  const confirmingInSheet = confirming && sheet
  const own = confirming
    ? <ConfirmPills box={box} question="Delete for everyone?" action="Delete" danger busy={remove.isPending} onCancel={() => setConfirming(false)} onConfirm={() => remove.mutate()} />
    : <>
      {data?.canManage && <SharePopover key={`share:${data.id}`} bot={bot} view={data} icon />}
      {data && <MoreMenu key={`more:${data.id}`} view={data} onCopy={copy} onDelete={() => setConfirming(true)} />}
    </>
  return <div className="flex min-h-0 w-full flex-1 flex-col bg-card phone:bg-canvas">
    <PaneHead sheet={sheet} tabs={tabs} enlarged={enlarged} onEnlarge={data ? onEnlarge : undefined} onClose={onClose} title={<>{data && !sheet && <KindTile kind={data.kind} title={data.title} small />}
      <span className="min-w-0 text-[13px] font-medium phone:text-[16px]">
        {data && <CompactTitle title={data.title} />}
        {compact && <span className="block truncate text-xs font-normal text-mute">{ACCESS_WORD[data.access]}</span>}
      </span></>}>
      {compact && !confirming && <span className="float flex shrink-0 items-center rounded-full bg-card">{latest && <VersionMenu view={latest} shown={data.ver} onPick={setPicked} />}{own}</span>}
    </PaneHead>
    {confirmingInSheet && <div className="flex justify-center border-b border-hair px-2 py-2 [&_span]:whitespace-normal">{own}</div>}
    {!confirmingInSheet && data?.live && <LiveBar view={data} botName={bot.name} onReload={() => setReloads((count) => count + 1)}>{!compact && own}</LiveBar>}
    {!compact && !confirmingInSheet && data && !data.live && <PaneBar>
      <Badge variant="secondary"><I icon={ACCESS_ICON[data.access]} size={11} />{ACCESS_WORD[data.access]}</Badge>
      {latest && <VersionMenu view={latest} shown={data.ver} onPick={setPicked} />}
      <span className="flex-1" />
      {own}
    </PaneBar>}
    {feedback}
    <Feedback className="px-3 py-2" error={remove.error} message="Couldn’t delete this file. Check whether it’s still available and try again." />
    <div className={cn('relative min-h-0 flex-1 overflow-hidden', still && 'pointer-events-none')}>
      {data && live ? <iframe key={reloads} title={data.title} src={withBase(live.url)} sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals" referrerPolicy="no-referrer" className="block size-full border-0 bg-card" /> : data ? <Viewer view={data} /> : <div className="grid size-full place-items-center">{gone ? <p className="m-0 p-6 text-center text-mute">This was deleted, or you can’t open it.</p> : <ErrorNote message={view.error?.message} />}</div>}
    </div>
  </div>
}

export function Viewer({ view }: { view: Pick<ArtifactView, 'id' | 'kind' | 'src' | 'title'> & { ver?: number; size?: number } }) {
  const kept = useRef<ShownSrc>(undefined)
  kept.current = keptSrc({ kept: kept.current, key: `${view.id}:${view.ver ?? ''}`, src: withBase(view.src), now: Date.now() })
  const src = kept.current.src
  switch (view.kind) {
    case 'page': return <iframe title={view.title} src={src} sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals" referrerPolicy="no-referrer" className="block size-full border-0 bg-card" />
    case 'pdf': return <iframe title={view.title} src={src} referrerPolicy="no-referrer" className="block size-full border-0 bg-card" />
    case 'image': return <div className="grid size-full place-items-center overflow-auto p-4"><img src={src} alt={view.title} className="max-h-full max-w-full rounded-lg object-contain" /></div>
    case 'md': return <Notes src={src} />
    case 'file': return <div className="flex size-full flex-col items-center justify-center gap-3 p-6 text-center">
      <KindTile kind="file" title={view.title} large />
      <div className="flex flex-col gap-0.5">
        <span className="text-base break-all text-ink">{view.title}</span>
        {view.size !== undefined && <span className="text-[13px] text-mute">{sizeOf(view.size)}</span>}
      </div>
      <a href={src} download={view.title} className={buttonVariants({ variant: 'secondary' })}>Download</a>
    </div>
  }
}

function Notes({ src }: { src: string }) {
  const ChatMarkdown = useContext(NotesMarkdown)
  const text = useQuery({ queryKey: ['artifact-text', src], queryFn: async () => {
    const response = await openhut.fetch({ path: src })
    if (!response.ok) throw new Error('These notes didn’t load. Try again.')
    return response.text()
  } })
  return <div className="size-full overflow-auto px-7 py-6 phone:px-4 phone:pt-1">
    {text.data !== undefined ? <div className="mx-auto max-w-[720px]"><ChatMarkdown text={text.data} /></div> : <ErrorNote message={text.error?.message} />}
  </div>
}

function VersionMenu({ view, shown, onPick }: { view: ArtifactView; shown: number; onPick: (ver: number | undefined) => void }) {
  if (!view.versions || view.versions.length < 2) return null
  return <DropdownMenu>
    <DropdownMenuTrigger className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'gap-1 px-2 text-[13px] data-popup-open:bg-soft')} aria-label="Versions">v{shown}{shown !== view.ver && ` of ${view.ver}`}<I icon={ArrowDown01Icon} size={12} /></DropdownMenuTrigger>
    <MenuCard label="Versions" className="w-72 max-w-72">
      {view.versions.map((version) => <Choice key={version.ver} name={`v${version.ver} · ${version.note || version.title}`} detail={version.ver === view.ver ? 'Latest' : ago(version.createdAt)} selected={version.ver === shown} onClick={() => onPick(version.ver === view.ver ? undefined : version.ver)} />)}
    </MenuCard>
  </DropdownMenu>
}

function MoreMenu({ view, onDelete, onCopy }: { view: ArtifactView; onDelete: () => void; onCopy: (text: string) => Promise<boolean> }) {
  const link = view.shareUrl ? `${location.origin}${withBase(view.shareUrl)}` : location.href
  return <DropdownMenu>
    <DropdownMenuTrigger className={HEAD_ICON} aria-label="More" title="More"><I icon={MoreHorizontalIcon} size={16} /></DropdownMenuTrigger>
    <MenuCard label="More" row>
      <DropdownMenuItem onClick={() => window.open(withBase(view.live && !view.live.asleep ? view.live.url : view.src), '_blank', 'noopener')}><I icon={LinkSquare02Icon} />Open in new tab</DropdownMenuItem>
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
  const people = usePeople().data ?? []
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
    if (!typed) return
    const email = typed.includes('@') ? typed : people.find((person) => person.name.toLowerCase().startsWith(typed.toLowerCase()))?.email
    if (!email) return setMissing('No one in your team by that name. Try their email.')
    setMissing(undefined)
    update.mutate({ add: [email] }, { onSuccess: () => { field.value = '' } })
  }
  const nameOf = (email: string) => people.find((person) => person.email === email)?.name ?? personName(email)
  const shown = view.shareUrl && `${location.host}${withBase(view.shareUrl)}`
  const phone = useMedia(PHONE)
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const content = <>
    <span className="text-xs text-mute">People with access</span>
    <form onSubmit={add} className="flex flex-col gap-1">
      <Input name="person" aria-label="Add people by name or email" placeholder="Add people by name or email" autoComplete="off" className="border-0 bg-sidebar px-2.5 text-[13px] phone:h-11" disabled={update.isPending} />
      {missing && <span role="alert" className="text-xs text-fail">{missing}</span>}
    </form>
    <div className="flex min-h-9 items-center gap-2.5">
      <Face bot={bot} size={28} />
      <span className="flex min-w-0 flex-1 flex-col leading-[1.3]"><span className="truncate">Everyone who can use {bot.name}</span><small className="text-xs text-mute">From the bot’s access</small></span>
      <span className="text-xs text-mute">Owners</span>
    </div>
    {view.people.map((email) => <div key={email} className="flex min-h-9 items-center gap-2.5">
      <PersonFace name={nameOf(email)} email={email} size={28} />
      <span className="flex min-w-0 flex-1 flex-col leading-[1.3]"><span className="truncate">{nameOf(email)}</span><small className="truncate text-xs text-mute">{email}</small></span>
      <span className="text-xs text-mute">Can view</span>
      <Button variant="ghost" type="button" size="icon-sm" aria-label={`Remove ${email}`} title="Remove" disabled={update.isPending} onClick={() => update.mutate({ remove: [email] })}><I icon={Cancel01Icon} size={14} /></Button>
    </div>)}
    <div role="separator" className="my-0.5 h-px bg-hair" />
    <span className="text-xs text-mute">General access</span>
    <ToggleGroup disabled={update.isPending || reset.isPending} variant="segmented" value={view.access} onPick={(access) => update.mutate({ access: access as ArtifactAccess })} aria-label="General access" className="grid grid-cols-3 rounded-[10px] p-[3px]">
      {(['private', 'team', 'link'] as const).map((access) => <ToggleGroupItem key={access} value={access} className="h-[30px] justify-center rounded-lg text-[13px] whitespace-nowrap phone:h-11 phone:px-1 phone:whitespace-normal">{ACCESS_WORD[access]}</ToggleGroupItem>)}
    </ToggleGroup>
    <span className="text-[13px] text-mute">{NOTE[view.access]}</span>
    <Feedback error={update.error} message="Couldn’t save access. Check who can open this file and try again." />
    <Feedback error={reset.error} message="Couldn’t confirm the reset. Refresh and check the link before sharing." />
    {view.shareUrl && <>
      <div className="flex items-center gap-1.5">
        <span className="flex h-8 min-w-0 flex-1 items-center truncate rounded-lg bg-sidebar px-2.5 font-mono text-xs text-body">{shown}</span>
        <CopyButton text={`${location.origin}${withBase(view.shareUrl)}`} label="Copy" size="default" />
      </div>
      <Button type="button" variant="link" className="self-start text-[13px]" disabled={reset.isPending || update.isPending} onClick={() => reset.mutate()}>Reset link</Button>
    </>}
  </>
  if (phone) return <>
    <Button variant="bare" type="button" className={HEAD_ICON} aria-label="Share" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}><I icon={Share03Icon} size={16} /></Button>
    {open && <Dialog size="full" nested label="Share" onClose={close} className="flex-col">
      <PhoneHeader label="Share" title="Share" onClose={close} />
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-4 pb-4 text-sm [&>*]:shrink-0">{content}</div>
    </Dialog>}
  </>
  return <Popover>
    <PopoverTrigger className={icon ? HEAD_ICON : cn(buttonVariants({ variant: 'ghost' }), 'px-2.5 data-popup-open:bg-soft')} aria-label="Share" title={icon ? 'Share' : undefined}><I icon={Share03Icon} size={16} />{!icon && 'Share'}</PopoverTrigger>
    <PopoverContent className="w-80">{content}</PopoverContent>
  </Popover>
}

// The split's tabs sit in the pane's header, sized like Capy's: a 44px row, 28px tabs, a × that shows on hover.

export function SplitTabs({ tabs, active, activeTab, onPick, onClose }: { tabs: SplitTab[]; active: string; activeTab: Ref<HTMLButtonElement>; onPick: (id: string) => void; onClose: (id: string) => void }) {
  const strip = useRef<HTMLDivElement>(null)
  // The picked tab is always in view, even when more tabs are open than fit.
  useEffect(() => { strip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [active, tabs.length])
  // A mouse wheel scrolls the strip sideways; a trackpad already does.
  const wheel = (event: WheelEvent<HTMLDivElement>) => { if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) event.currentTarget.scrollLeft += event.deltaY }
  return <div ref={strip} role="tablist" aria-label="Open in the split" onWheel={wheel} className="no-scrollbar flex min-w-0 flex-1 basis-full items-center gap-0.5 overflow-x-auto overscroll-x-contain">
    {tabs.map((tab) => <span key={tab.id} role="tab" aria-selected={tab.id === active} className="group/tab relative flex shrink-0">
      <Button ref={tab.id === active ? activeTab : undefined} type="button" variant="bare" onClick={() => onPick(tab.id)} className={cn('flex h-7 w-max max-w-60 min-w-40 items-center gap-1.5 rounded-md border-[0.5px] border-transparent pr-7 pl-2 text-xs font-medium', tab.id === active ? 'bg-picked text-ink' : 'text-mute hover:bg-hover hover:text-ink')}>
        <span className="flex shrink-0">{tab.icon ?? <ArtifactTabIcon id={tab.id} />}</span>
        <span className="min-w-0 truncate">{tab.label ?? <ArtifactTabLabel id={tab.id} />}</span>
        {tab.badge}
      </Button>
      <Button type="button" variant="bare" aria-label="Close tab" title="Close tab" onClick={() => onClose(tab.id)} className="absolute top-1/2 right-1 grid size-5 -translate-y-1/2 place-items-center rounded-[5px] p-0 text-mute opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100 hover:bg-hover hover:text-ink pointer-coarse:opacity-100"><I icon={Cancel01Icon} size={12} /></Button>
    </span>)}
  </div>
}

function useArtifactTab(id: string) {
  return useQuery({ queryKey: artifactKey(id), queryFn: () => fetchArtifact(id), retry: retryUnlessGone }).data
}

function ArtifactTabIcon({ id }: { id: string }) {
  const data = useArtifactTab(id)
  return data ? <I icon={kindIcon({ kind: data.kind, title: data.title })} size={14} /> : <span className="size-3.5" />
}

function ArtifactTabLabel({ id }: { id: string }) {
  return <CompactTitle title={useArtifactTab(id)?.title ?? 'Artifact'} />
}

function CompactTitle({ title }: { title: string }) {
  const { start, end } = titleParts(title)
  return <span className="flex" title={title}><span className="truncate">{start}</span>{end && <span className="shrink-0">{end}</span>}</span>
}
