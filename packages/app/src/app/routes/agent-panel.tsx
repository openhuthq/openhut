import { useEffect, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react'
import { ArchiveIcon, ArrowExpand01Icon, ArrowShrink01Icon, Cancel01Icon, CloudIcon, CpuIcon, DragDropVerticalIcon, Message01Icon, MinusSignIcon, PlusSignIcon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { AGENT_BOX } from '@openhut/common/agents/box.ts'
import type { Progress } from '@openhut/common/threads/progress.ts'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { Dot, I, ICON_BUTTON, type Tone } from '@/components/kit'
import { StatusMark, type Mark } from '@/components/status-mark'
import { agentPath, threadRoute } from '@/config/paths'
import { useThreads } from '@/features/threads/api/threads'
import { useArchiveWithUndo, useRows } from '@/features/threads/components/thread-list'
import { repliedAt, shownTitle, sideThreads, unread, type Row } from '@/features/threads/sidebar'
import { memberOf } from '@/lib/places'
import { ago } from '@/lib/format'
import { navigate, open } from '@/lib/router'
import { cn } from '@/lib/utils'
import { HERE } from '@/lib/openhut'
import { DEVICE_ICONS } from '@/lib/computers'
import { nameOf, useComputers } from '@/lib/queries/computers'
import { useCloudUrl } from '@/lib/queries/setup'

export const COMPUTER_PANE = 'computer'

const FIRST: Record<string, number> = { needs_you: 0, working: 1, in_review: 2 }
const GROUP: Record<string, string> = { needs_you: 'Needs you', working: 'Working', in_review: 'In review' }
const MARK = { needs_you: 'needs', working: 'working', in_review: 'review', done: 'done' } as const
const ROW = 'mx-1.5 flex h-[38px] items-center gap-2.5 rounded-[9px] px-3 text-left text-sm font-normal text-ink no-underline hover:bg-hover'
const HEAD_BUTTON = 'flex h-[30px] items-center gap-1 rounded-lg px-2.5 text-[13px] font-normal text-ink no-underline hover:bg-hover'
const FLOAT = 'absolute z-20 flex flex-col overflow-hidden rounded-2xl border border-hair bg-card shadow-pop'
const AT_KEY = 'openhut.computerOffset'
const MARGIN = 8
const HOME = { right: 24, bottom: 176 }

const inWork = (row: Row) => row.thread.progress && row.thread.progress.state !== 'done' ? row.thread.progress : undefined

export function useAgentThreads(agentId: string) {
  const threads = useThreads()
  const all = sideThreads((threads.data ?? []).filter((thread) => thread.id !== agentId && memberOf({ thread, agentId })))
  const rows = useRows([...all].sort((one, other) => Date.parse(repliedAt(other)) - Date.parse(repliedAt(one))))
  const needs = rows.filter((row) => inWork(row)?.state === 'needs_you' || row.status === 'needs').length
  return { pending: threads.isPending, rows, needs }
}

export function HeadIcon({ icon, label, active, badge, onClick }: { icon: IconSvgElement; label: string; active: boolean; badge?: ReactNode; onClick: () => void }) {
  return <Tooltip label={label}><Button type="button" variant="bare" aria-label={label} aria-pressed={active} onClick={onClick} className={cn(ICON_BUTTON, 'relative size-9 rounded-full', active ? 'bg-picked text-ink' : 'text-mute hover:text-ink')}>
    <I icon={icon} size={17} />{badge}
  </Button></Tooltip>
}

export function NeedsBadge({ count }: { count: number }) {
  return count ? <span className="absolute -top-0.5 -right-0.5 h-[17px] min-w-[17px] rounded-full border-2 border-canvas bg-[#c7880a] px-1 text-center text-[10px]/[13px] font-bold text-white tabular-nums">{count}</span> : null
}

export function ThreadsCard({ agent, threadId, onClose }: { agent: Agent; threadId: string; onClose: () => void }) {
  const { rows } = useAgentThreads(agent.id)
  const working = rows.filter(inWork).sort((one, other) => FIRST[inWork(one)?.state ?? ''] - FIRST[inWork(other)?.state ?? ''])
  const recent = rows.filter((row) => !inWork(row)).slice(0, 3)
  const current = rows.find((row) => row.thread.id === threadId)
  const extra = current && !working.includes(current) && !recent.includes(current) ? [current] : []
  const groups = Object.keys(GROUP).map((state) => ({ title: GROUP[state], rows: working.filter((row) => inWork(row)?.state === state) })).filter((group) => group.rows.length)
  return <section aria-label="Threads" className={cn(FLOAT, 'top-[60px] right-3 max-h-[calc(100%-200px)] w-[340px] animate-[fadein_.15s_ease-out]')}>
    <header className="flex h-[46px] shrink-0 items-center gap-1 border-b border-hair pr-2 pl-4">
      <h2 className="m-0 text-sm font-semibold">Threads</h2><span className="text-[13px] text-mute-2">· {rows.length}</span>
      <span className="flex-1" />
      <Button type="button" variant="bare" onClick={() => navigate(`${agentPath({ agentId: agent.id })}?new`)} className={HEAD_BUTTON}><I icon={PlusSignIcon} size={14} />New</Button>
      <Button type="button" variant="bare" onClick={() => open(`threads:${agent.id}`)} className={HEAD_BUTTON}>See all</Button>
      <Button type="button" variant="bare" aria-label="Close threads" title="Close" onClick={onClose} className={cn(ICON_BUTTON, 'size-[30px] text-mute')}><I icon={Cancel01Icon} size={15} /></Button>
    </header>
    <div className="no-scrollbar flex min-h-0 flex-col overflow-y-auto pt-1.5 pb-2">
      <a href={threadRoute({ agentId: agent.id, threadId: agent.id })} aria-current={threadId === agent.id ? 'page' : undefined} className={cn(ROW, threadId === agent.id && 'bg-picked font-semibold hover:bg-picked')}>
        <I icon={Message01Icon} size={15} className="shrink-0 text-mute" /><span className="min-w-0 flex-1 truncate">Main chat</span>
      </a>
      {groups.map((group) => <Group key={group.title} title={group.title}>{group.rows.map((row) => <ThreadLine key={row.thread.id} row={row} progress={inWork(row)} active={row.thread.id === threadId} />)}</Group>)}
      {recent.length + extra.length > 0 && <Group title={groups.length ? 'Recent' : undefined}>{[...recent, ...extra].map((row) => <ThreadLine key={row.thread.id} row={row} progress={undefined} active={row.thread.id === threadId} />)}</Group>}
    </div>
  </section>
}

function Group({ title, children }: { title?: string; children: ReactNode }) {
  return <>{title && <h3 className="m-0 mt-2.5 mb-1 px-4.5 text-xs font-normal text-mute-2">{title}</h3>}{children}</>
}

function ThreadLine({ row, progress, active }: { row: Row; progress: Progress | undefined; active: boolean }) {
  const { thread } = row
  const mark = progress ? MARK[progress.state] : markOf(row)
  const archive = useArchiveWithUndo(thread)
  return <div className="group relative">
    <a href={threadRoute({ agentId: thread.agentId, threadId: thread.id })} aria-current={active ? 'page' : undefined} className={cn(ROW, active && 'bg-picked font-semibold hover:bg-picked')}>
      {mark ? <StatusMark mark={mark} /> : <I icon={Message01Icon} size={15} className="shrink-0 text-mute" />}
      <span className="min-w-0 flex-1 truncate">{shownTitle(thread.title)}</span>
      <span className="shrink-0 text-[12.5px] font-normal text-mute-2 tabular-nums group-hover:invisible group-focus-within:invisible">{ago(thread.updatedAt)}</span>
    </a>
    <Tooltip label="Archive"><Button type="button" variant="bare" aria-label={`Archive ${shownTitle(thread.title)}`} disabled={archive.pending} onClick={archive.run} className="absolute top-1/2 right-3 grid size-7 -translate-y-1/2 place-items-center rounded-md p-0 text-mute opacity-0 group-hover:opacity-100 focus-visible:opacity-100 group-focus-within:opacity-100 hover:bg-hover hover:text-ink pointer-coarse:hidden"><I icon={ArchiveIcon} size={15} /></Button></Tooltip>
  </div>
}

function markOf({ thread, status }: Row): Mark | null {
  if (status === 'needs' || status === 'working' || status === 'failed') return status
  return unread(thread) ? 'unread' : null
}

function useMachine(agent: Agent) {
  const computers = useComputers()
  const cloudUrl = useCloudUrl()
  const id = agent.runsOn ?? HERE
  const cloud = !!cloudUrl && id === HERE
  const computer = computers.data?.find((each) => each.id === id)
  const memoryGb = (agent.browser ? AGENT_BOX.browserMemoryMib : AGENT_BOX.memoryMib) / 1024
  return { icon: cloud ? CloudIcon : DEVICE_ICONS.server, where: cloud ? 'Cloud' : nameOf({ computers: computers.data, id }), cpus: `${AGENT_BOX.cpus} vCPU`, memory: `${memoryGb} GB`, gvisor: computer?.gvisor ?? null }
}

function stateOf({ agent, browsing }: { agent: Agent; browsing: boolean }): [Tone | undefined, string] {
  if (agent.asleep) return [undefined, 'Asleep']
  if (agent.health === 'starting') return ['wait', 'Starting']
  if (agent.health === 'not_answering' || agent.health === 'setup_failed' || agent.health === 'no_seat') return ['bad', 'Not answering']
  return ['on', browsing ? 'Browsing' : 'Awake']
}

export function ComputerDot({ agent, browsing }: { agent: Agent; browsing: boolean }) {
  const [tone] = stateOf({ agent, browsing })
  return <span className="absolute top-1.5 right-1.5 grid size-2.5 place-items-center rounded-full bg-canvas"><Dot tone={tone ?? 'off'} /></span>
}

// The agent's computer as a small window the person can drag anywhere over the chat and the split.
export function ComputerWindow({ agent, browsing, shown, preview, onExpand, onHide }: { agent: Agent; browsing: boolean; shown: boolean; preview?: ReactNode; onExpand: () => void; onHide: () => void }) {
  const machine = useMachine(agent)
  const [tone, word] = stateOf({ agent, browsing })
  const box = useRef<HTMLElement>(null)
  const [at, setAt] = useState(savedAt)
  const [drag, setDrag] = useState<{ clientX: number; clientY: number; x: number; y: number }>()
  useEffect(() => {
    if (!drag) return
    const move = (event: PointerEvent) => {
      const node = box.current
      const parent = node?.offsetParent
      if (!node || !parent) return
      setAt({
        x: clamp({ value: drag.x + event.clientX - drag.clientX, min: node.offsetWidth + HOME.right + MARGIN - parent.clientWidth, max: HOME.right - MARGIN }),
        y: clamp({ value: drag.y + event.clientY - drag.clientY, min: node.offsetHeight + HOME.bottom + MARGIN - parent.clientHeight, max: HOME.bottom - MARGIN }),
      })
    }
    const up = () => setDrag(undefined)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
  }, [drag])
  useEffect(() => { if (!drag) try { localStorage.setItem(AT_KEY, JSON.stringify(at)) } catch { return } }, [drag, at])
  const grab = (event: ReactPointerEvent) => {
    if (event.button || (event.target as Element).closest('button')) return
    event.preventDefault()
    setDrag({ clientX: event.clientX, clientY: event.clientY, ...at })
  }
  return <section ref={box} aria-label="Computer" hidden={!shown} style={{ translate: `${at.x}px ${at.y}px` }} className={cn(FLOAT, 'right-6 bottom-44 w-[340px] rounded-[14px]', drag && 'select-none')}>
    <div onPointerDown={grab} className={cn('flex h-[38px] shrink-0 touch-none items-center gap-2 pr-1 pl-2.5', drag ? 'cursor-grabbing' : 'cursor-grab')}>
      <I icon={DragDropVerticalIcon} size={14} className="shrink-0 text-mute-2" />
      <Dot tone={tone ?? 'off'} />
      <span className="text-[13px] font-semibold whitespace-nowrap">{word}</span>
      <span className="flex-1" />
      <Tooltip label="Expand, with full specs"><Button type="button" variant="bare" aria-label="Expand computer" onClick={onExpand} className={cn(ICON_BUTTON, 'size-7 text-mute')}><I icon={ArrowExpand01Icon} size={14} /></Button></Tooltip>
      <Tooltip label="Hide"><Button type="button" variant="bare" aria-label="Hide computer" onClick={onHide} className={cn(ICON_BUTTON, 'size-7 text-mute')}><I icon={MinusSignIcon} size={14} /></Button></Tooltip>
    </div>
    {preview && <div className="overflow-hidden px-1.5 [&_section]:rounded-lg [&_section]:bg-transparent">{preview}</div>}
    <div className="flex h-8 items-center gap-2 px-3 text-xs whitespace-nowrap text-mute-2">
      <I icon={CpuIcon} size={13} /><span className="truncate">{machine.where} · {machine.cpus} · {machine.memory}</span>
    </div>
  </section>
}

// The computer as a tab in the split: the live view, larger, and its full specs.
export function ComputerPane({ agent, browsing, preview, enlarged, onEnlarge, onTakeOver, onClose }: { agent: Agent; browsing: boolean; preview?: ReactNode; enlarged?: boolean; onEnlarge?: (enlarged: boolean) => void; onTakeOver?: () => void; onClose: () => void }) {
  const machine = useMachine(agent)
  const [tone, word] = stateOf({ agent, browsing })
  const specs: [string, ReactNode][] = [
    ['Status', <span className="flex items-center gap-1.5"><Dot tone={tone ?? 'off'} />{word}</span>],
    ['Runs on', <span className="flex items-center gap-1.5"><I icon={machine.icon} size={14} className="text-mute" />{machine.where}</span>],
    ['CPU', machine.cpus],
    ['Memory', agent.browser ? `${machine.memory} · browser on` : machine.memory],
    ['Sandbox', machine.gvisor === null ? 'Docker' : machine.gvisor ? 'gVisor' : 'Docker, no gVisor'],
  ]
  return <div className="flex min-h-0 w-full flex-1 flex-col bg-card">
    <header className="flex h-[60px] shrink-0 items-center gap-2 border-b border-hair bg-canvas pr-2.5 pl-4">
      <span className="min-w-0 truncate font-medium">Computer</span>
      <span className="flex-1" />
      {onEnlarge && <Button variant="ghost" type="button" size="icon" className="text-ink" aria-label={enlarged ? 'Shrink' : 'Enlarge'} title={enlarged ? 'Shrink' : 'Enlarge'} onClick={() => onEnlarge(!enlarged)}><I icon={enlarged ? ArrowShrink01Icon : ArrowExpand01Icon} size={16} /></Button>}
      <Button variant="ghost" type="button" size="icon" className="text-ink" aria-label="Back to the floating window" title="Back to the floating window" onClick={onClose}><I icon={Cancel01Icon} size={16} /></Button>
    </header>
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5">
      {preview && <div className="overflow-hidden rounded-xl border border-hair [&_section]:bg-transparent">{preview}</div>}
      <div className="flex items-center gap-4 rounded-xl border border-hair bg-sidebar px-4 py-3.5">
        <dl className="m-0 grid min-w-0 flex-1 grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-x-4.5 gap-y-2">
          {specs.map(([label, value]) => <div key={label} className="flex min-w-0 flex-col gap-px text-[13px]/[19px]"><dt className="text-xs text-mute-2">{label}</dt><dd className="m-0 truncate">{value}</dd></div>)}
        </dl>
        {onTakeOver && <Button type="button" variant="secondary" size="sm" onClick={onTakeOver}>Take over</Button>}
      </div>
    </div>
  </div>
}

function clamp({ value, min, max }: { value: number; min: number; max: number }) {
  return Math.round(Math.min(max, Math.max(Math.min(min, max), value)))
}

function savedAt(): { x: number; y: number } {
  const fallback = { x: 0, y: 0 }
  try {
    const saved = JSON.parse(localStorage.getItem(AT_KEY) ?? '') as unknown
    return saved && typeof saved === 'object' && 'x' in saved && 'y' in saved && typeof saved.x === 'number' && typeof saved.y === 'number' ? { x: saved.x, y: saved.y } : fallback
  } catch { return fallback }
}
