import { useEffect, useState, type MouseEvent, type ReactElement, type SyntheticEvent } from 'react'
import { AlertCircleIcon, StopCircleIcon, ArchiveIcon, ArrowDown01Icon, CheckmarkCircle02Icon, DashedLineCircleIcon, HistoryIcon, WebhookIcon, Loading02Icon, Menu01Icon, Link01Icon, PencilEdit02Icon, PlusSignIcon, Tick02Icon, Undo02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogFoot, DialogTitle } from '@/components/ui/dialog'
import { PHONE, useMedia } from '@/lib/media'
import { Tooltip } from '@/components/ui/tooltip'
import { DropdownMenuItem, LongPressMenu } from '@/components/ui/dropdown-menu'
import { Face } from '@/components/agent-face'
import { Glyph } from '@/components/glyph'
import { isBrand } from '@/components/brand-icons'
import { HOVER, I, PICKED } from '@/components/kit'
import { SETTLE_AFTER_MS, SIDEBAR, SIDEBAR_MUTE } from '@/components/sidebar-scale'
import { SidebarSection } from '@/components/sidebar-section'
import { agentPath, NEW_THREAD_PATH, threadRoute } from '@/config/paths'
import { useArchiveThread, useListedThreads, useRenameThread, useSeeThread, useUnarchiveThread } from '@/features/threads/api/threads'
import { clusterSpots, needsCount, rowStatus, settle, shownTitle, unread, sideThreads, type Row, type RowStatus } from '@/features/threads/sidebar'
import type { SourcedThread } from '@/lib/places'
import { useAgents } from '@/lib/queries/agents'
import { busyNow, useLiveVersion } from '@/lib/thread-live'
import { copyText } from '@/lib/clipboard'
import { ago } from '@/lib/format'
import { navigate, open, usePath } from '@/lib/router'
import { toast, toastError, toastUndo } from '@/lib/toast'
import { Orb } from '@/components/orb'
import { cn } from '@/lib/utils'
import { SwipeAction } from '@/components/swipe-action'
import { hasDraft } from '@/features/threads/components/composer'

export function useRows(threads: SourcedThread[]): Row[] {
  useLiveVersion()
  return threads.map((thread) => ({ thread, status: rowStatus({ thread, working: busyNow(thread.id) }) }))
}

export function useMyRows(): { rows: Row[]; loaded: boolean } {
  const threads = useListedThreads({ mine: true })
  return { rows: useRows(sideThreads(threads.data ?? [])), loaded: !!threads.data }
}

export function openThreadId(path: string): string | undefined {
  const match = /^\/agents\/[^/]+\/threads\/([^/]+)/.exec(path)
  return match ? decodeURIComponent(match[1]) : undefined
}

const PILL: Record<Exclude<RowStatus, null>, { label: string; className: string }> = {
  needs: { label: 'Needs you', className: 'text-wait bg-[color-mix(in_oklch,var(--wait)_16%,transparent)]' },
  working: { label: 'Working', className: 'text-hue-blue bg-[color-mix(in_oklch,var(--hue-blue)_16%,transparent)]' },
  failed: { label: 'Failed', className: 'text-fail bg-[color-mix(in_oklch,var(--fail)_14%,transparent)]' },
  stopped: { label: 'Stopped', className: 'text-mute bg-soft' },
  done: { label: 'Done', className: 'text-hue-green bg-[color-mix(in_oklch,var(--hue-green)_16%,transparent)]' },
}

export function StatusPill({ status }: { status: Exclude<RowStatus, null> }) {
  const pill = PILL[status]
  return <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full whitespace-nowrap', 'h-[18px] px-1.5 text-[11px]/[16px] font-medium', pill.className)}>
    {status === 'working'
      ? <i aria-hidden className="size-2 animate-spin rounded-full border-[1.5px] border-current border-t-transparent" />
      : <i aria-hidden className="size-1.5 rounded-full bg-current" />}
    {pill.label}
  </span>
}

const CLUSTER = { 24: { box: 'size-6', badge: 'size-3 text-[7px]' }, 32: { box: 'size-8', badge: 'size-4 text-[9px]' }, 40: { box: 'size-10', badge: 'size-5 text-[10px]' } }

const STATUS_ICON: Record<Exclude<RowStatus, null>, { icon: IconSvgElement; tone: string }> = {
  needs: { icon: AlertCircleIcon, tone: 'text-wait' },
  working: { icon: DashedLineCircleIcon, tone: 'text-hue-blue animate-spin [animation-duration:2.5s]' },
  failed: { icon: AlertCircleIcon, tone: 'text-fail' },
  stopped: { icon: StopCircleIcon, tone: 'text-mute' },
  done: { icon: CheckmarkCircle02Icon, tone: 'text-hue-green' },
}

export function StatusIcon({ status }: { status: RowStatus }) {
  if (!status) return <span aria-hidden data-blank className="size-3.5 shrink-0" />
  if (status === 'working') return <Tooltip label={PILL[status].label}><span role="img" aria-label={PILL[status].label} className="grid size-3.5 shrink-0 place-items-center"><Orb state="solving" size={14} /></span></Tooltip>
  const { icon, tone } = STATUS_ICON[status]
  return <Tooltip label={PILL[status].label}><span role="img" aria-label={PILL[status].label} className={cn('grid size-3.5 shrink-0 place-items-center', tone)}><I icon={icon} size={14} /></span></Tooltip>
}

export function ThreadFaces({ ids, size = 24 }: { ids: string[]; size?: 24 | 32 | 40 }) {
  const agents = useAgents().data ?? []
  const faced = ids.flatMap((id) => agents.find((agent) => agent.id === id) ?? [])
  const look = CLUSTER[size]
  const spots = clusterSpots({ count: faced.length, box: size })
  const shown = faced.length > 2 ? faced.slice(0, 1) : faced
  const more = faced.length > 2 && spots[1]
  const names = faced.map((agent, index) => index === 0 && faced.length > 1 ? `${agent.name} (leads)` : agent.name).join(', ')
  return <span role="img" aria-label={names} title={names} className={cn('relative block shrink-0', look.box)}>
    {shown.map((agent, index) => <span key={agent.id} className={cn('absolute flex', index > 0 && 'z-[1] rounded-full bg-card shadow-[0_0_0_1.5px_var(--card)]')} style={{ left: spots[index].left, top: spots[index].top }}><Face agent={agent} size={spots[index].size} /></span>)}
    {more && <span className={cn('absolute grid place-items-center rounded-full bg-mid font-medium text-ink tabular-nums shadow-[0_0_0_1.5px_var(--card)]', 'z-[2]', look.badge)} style={{ left: more.left, top: more.top }}>+{faced.length - 1}</span>}
  </span>
}

export function RowFaces({ ids }: { ids: string[] }) {
  const agents = useAgents().data ?? []
  const faced = ids.flatMap((id) => agents.find((agent) => agent.id === id) ?? [])
  const names = faced.map((agent) => agent.name).join(', ')
  return <span role="img" aria-label={names} title={names} className="flex shrink-0 items-center">
    {faced.slice(0, 3).map((agent, index) => <span key={agent.id} className={cn('relative flex', STACK[index], index > 0 && '-ml-1')}><Face agent={agent} size={16} /></span>)}
    {faced.length > 3 && <span className={cn('ml-0.5', SIDEBAR.meta)}>+{faced.length - 3}</span>}
  </span>
}

export const LIFTED = 'pointer-coarse:transition-[scale,box-shadow,background-color] pointer-coarse:data-popup-open:scale-[.96] pointer-coarse:data-popup-open:bg-card pointer-coarse:data-popup-open:shadow-menu'

const STACK = ['z-[3]', 'z-[2]', 'z-[1]']

export function membersOf(thread: Pick<SourcedThread, 'lead' | 'members'>): string[] {
  return [thread.lead, ...thread.members.filter((id) => id !== thread.lead)]
}

function stop(event: SyntheticEvent) {
  event.stopPropagation()
}

export function RenameField({ title, onDone, className }: { title: string; onDone: (title: string | null) => void; className?: string }) {
  const finish = (value: string) => onDone(value.trim() && value.trim() !== title ? value.trim().slice(0, 80) : null)
  const phone = useMedia(PHONE)
  if (phone) return <>
    <span className="min-w-0 flex-1 truncate">{shownTitle(title)}</span>
    <span className="contents" onPointerDown={stop} onTouchStart={stop} onMouseDown={stop} onClick={stop} onContextMenu={stop}><Dialog size="confirm" label="Rename thread" onClose={() => onDone(null)}>
      <form className="flex flex-col" onSubmit={(event) => {
        event.preventDefault()
        finish((event.currentTarget.elements.namedItem('title') as HTMLInputElement).value)
      }}>
        <div className="flex flex-col gap-3 px-5 pt-5 pb-2"><DialogTitle className="text-[17px] font-semibold">Rename thread</DialogTitle>
          <Input autoFocus name="title" defaultValue={title} aria-label="Thread name" maxLength={80} className="h-11 text-[16px]" onFocus={(event) => event.currentTarget.select()} /></div>
        <DialogFoot><Button type="button" variant="secondary" onClick={() => onDone(null)}>Cancel</Button><Button type="submit" variant="primary">Save</Button></DialogFoot>
      </form>
    </Dialog></span>
  </>
  return <Input autoFocus defaultValue={title} aria-label="Thread name" maxLength={80} className={cn('h-7 min-w-0 flex-1 px-1.5 text-[14px]', className)}
    onFocus={(event) => event.currentTarget.select()} onClick={(event) => event.preventDefault()}
    onBlur={(event) => finish(event.currentTarget.value)}
    onKeyDown={(event) => {
      if (event.key === 'Enter') { event.preventDefault(); finish(event.currentTarget.value) }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onDone(null) }
    }} />
}

export function useArchiveWithUndo(thread: SourcedThread) {
  const archive = useArchiveThread(thread)
  const unarchive = useUnarchiveThread(thread)
  const active = openThreadId(usePath()) === thread.id
  return {
    pending: archive.isPending,
    run: () => void archive.mutateAsync(undefined).then(() => {
      if (active) navigate(agentPath({ agentId: thread.agentId }))
      toastUndo({ title: `Archived ${shownTitle(thread.title)}`, onUndo: () => void unarchive.mutateAsync(undefined).catch(toastError) })
    }, toastError),
  }
}

export function ThreadMenu({ thread, onRename, onArchive, children }: { thread: SourcedThread; onRename: () => void; onArchive: () => void; children: ReactElement }) {
  const link = () => void copyText(`${location.origin}${threadRoute({ agentId: thread.agentId, threadId: thread.id })}`).then((copied) => copied && toast('Link copied'))
  return <LongPressMenu menu={<>
    <DropdownMenuItem onClick={onRename}><I icon={PencilEdit02Icon} size={16} />Rename</DropdownMenuItem>
    <DropdownMenuItem onClick={onArchive}><I icon={ArchiveIcon} size={16} />Archive</DropdownMenuItem>
    <DropdownMenuItem onClick={link}><I icon={Link01Icon} size={16} />Copy link</DropdownMenuItem>
  </>}>{children}</LongPressMenu>
}

const ROW = cn('group/thread relative block w-full shrink-0 rounded-lg text-left text-inherit no-underline data-popup-open:bg-picked phone:rounded-2xl', LIFTED, SIDEBAR.threadRow)

const SOURCE_WORD: Record<string, string> = { routine: 'Routine', webhook: 'Webhook', discord: 'Discord', slack: 'Slack', telegram: 'Telegram', whatsapp: 'WhatsApp' }

function RowSource({ source }: { source: SourcedThread['source'] }) {
  if (source === 'app') return null
  const mark = isBrand(source) ? <Glyph name={source} size={12} /> : <I icon={source === 'routine' ? HistoryIcon : WebhookIcon} size={12} />
  return <span className="flex min-w-0 items-center gap-1">{mark}<span className="truncate">{SOURCE_WORD[source]}</span></span>
}

function LeadFace({ id }: { id: string }) {
  const lead = useAgents().data?.find((agent) => agent.id === id)
  return <span className="hidden size-10 place-items-center phone:row-span-2 phone:grid">{lead && <Face agent={lead} size={SIDEBAR.agentFace} />}</span>
}

function RowLead({ ids }: { ids: string[] }) {
  const agents = useAgents().data ?? []
  const lead = agents.find((agent) => agent.id === ids[0])
  if (!lead) return null
  return <span className="flex min-w-0 items-center gap-1.5"><span className="contents phone:hidden"><Face agent={lead} size={SIDEBAR.threadFace} /></span><span className="truncate">{lead.name}</span>{ids.length > 1 && <span className="shrink-0 tabular-nums">+{ids.length - 1}</span>}</span>
}

function RowState({ thread, status }: Row) {
  if (status === 'working') return <span className="flex items-center gap-1 text-hue-blue" title="Working"><Orb state="solving" size={16} /><span className="phone:hidden">{ago(thread.updatedAt)}</span></span>
  if (status === 'needs') return <span role="img" aria-label="Needs you" title="Needs you" className="flex text-wait"><I icon={AlertCircleIcon} size={15} /></span>
  if (status === 'failed') return <span role="img" aria-label="Failed" title="Failed" className="flex text-fail"><I icon={AlertCircleIcon} size={15} /></span>
  if (status === 'done') return <span role="img" aria-label="Done" title="Done" className="flex text-hue-green"><I icon={CheckmarkCircle02Icon} size={15} /></span>
  return <time dateTime={thread.updatedAt} className={SIDEBAR_MUTE}>{ago(thread.updatedAt)}<span className="hidden phone:inline"> ago</span></time>
}

function SideRow({ row, active, settled, onSettle: settleRow }: { row: Row; active: boolean; settled: boolean; onSettle: () => void }) {
  const { thread, status } = row
  const phone = useMedia(PHONE)
  const [renaming, setRenaming] = useState(false)
  const rename = useRenameThread(thread)
  const archive = useArchiveWithUndo(thread)
  const loud = !settled && (status !== null || unread(thread))
  const onSettle = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    settleRow()
  }
  const done = (title: string | null) => {
    setRenaming(false)
    if (title) rename.mutate(title, { onError: toastError })
  }
  return <SwipeAction label="Archive" onAction={archive.run}><ThreadMenu thread={thread} onRename={() => setRenaming(true)} onArchive={archive.run}>
    <a href={threadRoute({ agentId: thread.agentId, threadId: thread.id })} aria-current={active ? 'page' : undefined} className={cn(ROW, HOVER, active && PICKED, 'phone:grid phone:grid-cols-[40px_minmax(0,1fr)] phone:items-center phone:gap-x-3')}>
      <LeadFace id={thread.lead} />
      <span className={SIDEBAR.threadLine}>
        {renaming
          ? <RenameField title={thread.title} onDone={done} />
          : <span className={cn('min-w-0 flex-1 truncate', SIDEBAR.title, loud || active ? SIDEBAR.titleLoud : SIDEBAR.titleQuiet)}>{shownTitle(thread.title)}</span>}
        {(!renaming || phone) && <span className={cn('relative', SIDEBAR.statusSlot)}>
          <span className={cn('inline-flex justify-end transition-opacity', status !== 'working' && 'group-hover/thread:opacity-0 group-has-[:focus-visible]/thread:opacity-0')}><RowState thread={thread} status={status} /></span>
          {status !== 'working' && <Tooltip label={settled ? 'Un-settle' : 'Settle'}><Button type="button" variant="bare" aria-label={`${settled ? 'Un-settle' : 'Settle'} ${shownTitle(thread.title)}`} onClick={onSettle}
            className="pointer-events-none absolute inset-y-0 right-0 -mr-2 inline-flex h-auto cursor-pointer items-center rounded-md border-0 bg-transparent px-2 text-mute opacity-0 transition-opacity group-hover/thread:pointer-events-auto group-hover/thread:opacity-100 hover:text-ink focus-visible:pointer-events-auto focus-visible:opacity-100">
            <I icon={settled ? Undo02Icon : Tick02Icon} size={settled ? 14 : 12} />
          </Button></Tooltip>}
        </span>}
      </span>
      <span className={SIDEBAR.threadMeta}>{hasDraft(thread.id) && <span className="shrink-0 font-medium text-fail">Draft</span>}<RowLead ids={membersOf(thread)} /><RowSource source={thread.source} /></span>
    </a>
  </ThreadMenu></SwipeAction>
}

function useMinute(): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

const SETTLED_KEY = 'openhut.threads.settled'

function useSettledOpen(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(SETTLED_KEY) === '1' } catch { return false } })
  return [open, (next) => { setOpen(next); try { localStorage.setItem(SETTLED_KEY, next ? '1' : '0') } catch { return } }]
}

export function SidebarThreads() {
  const path = usePath()
  const { rows, loaded } = useMyRows()
  const activeId = openThreadId(path)
  const now = useMinute()
  const [kept, setKept] = useState<string[]>([])
  const { active, settled } = settle({ rows, keep: [...kept, ...activeId ? [activeId] : []], now, after: SETTLE_AFTER_MS })
  const settleRow = (thread: SourcedThread) => {
    setKept((was) => was.filter((id) => id !== thread.id))
    void see({ agentId: thread.agentId, threadId: thread.id })
    toastUndo({ title: `Settled ${shownTitle(thread.title)}`, onUndo: () => setKept((was) => [...was, thread.id]) })
  }
  const [settledOpen, setSettledOpen] = useSettledOpen()
  const archived = useListedThreads({ mine: true, archived: true }).data?.length ?? 0
  const see = useSeeThread()
  const markRead = () => void Promise.all(rows.filter((row) => unread(row.thread)).map((row) => see({ agentId: row.thread.agentId, threadId: row.thread.id })))
  return <section aria-label="Threads" className={cn('flex-1', SIDEBAR.rows, SIDEBAR.sectionBreak)}>
    <SidebarSection title="Threads" className="mb-1.5"
      add={<Tooltip label="New thread"><a href={NEW_THREAD_PATH} aria-label="New thread" className={cn(SIDEBAR.sectionButton, HOVER, 'no-underline')}><I icon={PlusSignIcon} size={16} /></a></Tooltip>}
      menu={<>
        <DropdownMenuItem onClick={markRead}><I icon={CheckmarkCircle02Icon} size={16} />Mark all as read</DropdownMenuItem>
        <DropdownMenuItem onClick={() => open('threads')}><I icon={Menu01Icon} size={16} />View all threads</DropdownMenuItem>
      </>} />
    {active.map((row) => <SideRow key={row.thread.id} row={row} active={row.thread.id === activeId} settled={false} onSettle={() => settleRow(row.thread)} />)}
    {loaded && !active.length && <p className={cn('m-0 px-2.5 pt-1 pb-2 text-[13px]/[18px] font-book', SIDEBAR_MUTE)}>{rows.length || archived ? 'All caught up' : 'No threads yet'}</p>}
    {loaded && !rows.length && archived > 0 && <Button type="button" variant="bare" onClick={() => open('threads')} className={cn('w-fit justify-start font-normal hover:text-ink', SIDEBAR.settled)}>
      Archived<span className="ml-1 tabular-nums">{archived}</span><I icon={ArrowDown01Icon} size={12} className="ml-0.5 -rotate-90" />
    </Button>}
    {settled.length > 0 && <div className={cn('mt-auto pt-3 pb-1 phone:mt-0', SIDEBAR.rows)}>
      <Button type="button" variant="bare" aria-expanded={settledOpen} onClick={() => setSettledOpen(!settledOpen)} className={cn('w-fit justify-start font-normal hover:text-ink', SIDEBAR.settled)}>
        Settled<span className="ml-1 tabular-nums">{settled.length}</span><I icon={ArrowDown01Icon} size={12} className={cn('ml-0.5 transition-transform', !settledOpen && '-rotate-90')} />
      </Button>
      {settledOpen && settled.map((row) => <SideRow key={row.thread.id} row={row} active={row.thread.id === activeId} settled onSettle={() => setKept((was) => [...was, row.thread.id])} />)}
    </div>}
  </section>
}

export function useNeedsYou(): number {
  return needsCount(useMyRows().rows)
}
