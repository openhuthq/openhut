import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Message01Icon, Robot02Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Delegation } from '@openhut/common/threads/delegation.ts'
import { Button } from '@/components/ui/button'
import { Face } from '@/components/bot-face'
import { I } from '@/components/kit'
import { StatusMark } from '@/components/status-mark'
import { CoderMark } from '@/components/coder-mark'
import { artifactPath, THREAD_PREFIX } from '@/config/paths'
import { useBots } from '@/lib/queries/bots'
import { usePresence } from '@/lib/motion'
import type { SourcedThread } from '@/lib/places'
import { navigate } from '@/lib/router'
import { PHONE, useMedia } from '@/lib/media'
import { busyNow, useLiveVersion } from '@/lib/thread-live'
import { useDelegations, useThreads } from '@/features/threads/api/threads'
import { rowStatus, shownTitle } from '@/features/threads/sidebar'
import { SettledInPlace, useInPlace, useSettleActions } from '@/features/threads/components/settle-actions'
import { running as isRunning } from '../settle'
import { ThreadViewport } from './thread-viewport'
import { botCapacity, elapsedLabel } from '../bot-viewport'
import { cn } from '@/lib/utils'

type Mark = Delegation['state']
export type Tracked = { activeWork?: boolean; id: string; title: string; agentId: string; mark: Mark; at: string; to: Delegation['to'] }
export const WORD = { needs: 'Needs you', working: 'Working', review: 'In review', done: 'Done' }

export function useTracked({ parentId, enabled }: { parentId: string; enabled: boolean }): Tracked[] | undefined {
  return useDelegations({ parentId, enabled }).data?.map((each) => ({ id: each.id, activeWork: each.activeWork, title: each.title, agentId: each.lead, mark: each.state, at: each.updatedAt, to: each.to }))
}

const RECENT = 10 * 60_000
type Item = Tracked & { thread: Pick<SourcedThread, 'id' | 'agentId' | 'title' | 'archived' | 'snoozedUntil' | 'turns' | 'activeTurn' | 'status' | 'waiting' | 'createdAt'>; started?: number; working: boolean }
const runOf = (row: Tracked): Item['thread'] => ({ id: row.id, agentId: row.agentId, title: row.title, archived: false, snoozedUntil: null, turns: [], activeTurn: null, status: null, waiting: false, createdAt: row.at })

export function botRows(tracked: Tracked[], threads: SourcedThread[], now: number): Item[] {
  // Only the parent query establishes ownership. The open list adds member state and live turns.
  if (!tracked.length) return []
  const byId = new Map(threads.map(thread => [thread.id, thread]))
  return tracked.flatMap((row): Item[] => {
    const thread = byId.get(row.id) ?? (row.to === 'thread' ? undefined : runOf(row))
    if (!thread || thread.archived || thread.snoozedUntil || thread.id === thread.agentId) return []
    const running = thread.turns.find(turn => turn.agentId === row.agentId && turn.state === 'running')
    const working = !!row.activeWork || row.mark === 'working' || isRunning(thread, busyNow(row.id))
    const status = rowStatus({ thread, working })
    const mark = status === 'needs' || status === 'working' ? status : row.mark
    const age = now - Date.parse(row.at)
    if (mark === 'done' && !(age >= 0 && age < RECENT)) return []
    const started = running && Date.parse(running.startedAt)
    return [{ ...row, thread, mark, working, title: shownTitle(row.title), started: started && started <= now ? started : undefined }]
  }).sort((a, b) => Date.parse(a.thread.createdAt) - Date.parse(b.thread.createdAt) || a.id.localeCompare(b.id))
}

type Parent = { covered?: boolean; agentId: string; parentId: string }

export function TrackedThreads({ covered, agentId: botId, parentId, onShow }: Parent & { onShow: () => void }) {
  const tracked = useTracked({ parentId, enabled: true })
  const threads = useThreads().data
  useLiveVersion()
  const [, refresh] = useState(0)
  const live = botRows(tracked ?? [], threads ?? [], Date.now())
  const actions = useSettleActions({ phoneList: useMedia(PHONE), parentId, active: live.map(row => row.thread), open: live.filter(row => !row.working).map(row => ({ ...row.thread, mark: row.mark })) })
  const kept = useInPlace({ rows: live, idOf: row => row.id, settled: actions.settled, saving: actions.saving })
  const rows = kept.rows
  // A fast replacement can remove and restore the pill between viewport resize notifications.
  const visible = rows.length > 0 || actions.hasFeedback
  useLayoutEffect(() => { if (visible) onShow() }, [visible, onShow])
  const expires = Math.min(...live.filter(row => row.mark === 'done').map(row => Date.parse(row.at) + RECENT))
  useEffect(() => {
    if (!Number.isFinite(expires)) return
    const timer = setTimeout(() => refresh(n => n + 1), Math.max(0, expires - Date.now()))
    return () => clearTimeout(timer)
  }, [expires])
  return visible ? <BotsPill covered={covered} agentId={botId} parentId={parentId} rows={rows} actions={actions} kept={kept} /> : null
}

function BotsPill({ covered, agentId: botId, parentId, rows, actions, kept }: Parent & { rows: Item[]; actions: ReturnType<typeof useSettleActions>; kept: ReturnType<typeof useInPlace<Item>> }) {
  const bots = useBots().data ?? []
  const [open, setOpen] = useState(false)
  const [capacity, setCapacity] = useState(1)
  const [focusInside, setFocusInside] = useState(false)
  const { mounted, closing } = usePresence(open)
  const trigger = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const pressed = useRef<HTMLButtonElement | null>(null)
  const id = 'bots-' + useId()
  const { busy, blocked, change, reopen, feedback } = actions
  useLayoutEffect(() => {
    if (open && actions.issue && card.current) card.current.scrollTop = card.current.scrollHeight
  }, [open])
  const count = rows.filter(row => !kept.settling(row)).length
  useLayoutEffect(() => {
    const scope = trigger.current?.closest('[data-bots]')
    return () => {
      if (!scope?.contains(document.activeElement)) return
      const fallback = scope.closest('[data-thread-view]')?.querySelector<HTMLElement>('button[aria-label="Threads"], [data-phone-nav], [data-thread-title]')
      requestAnimationFrame(() => {
        if (document.activeElement === document.body && fallback?.isConnected && !fallback.closest('[inert]')) fallback.focus({ preventScroll: true })
      })
    }
  }, [])
  useEffect(() => {
    if (covered || !open) return
    const outside = (event: Event) => {
      const target = event.target as Element
      if (!trigger.current?.contains(target) && !card.current?.contains(target) && !target.closest('[role="dialog"], [role="alertdialog"]')) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || (event.target as Element).closest?.('[role="alertdialog"]')) return
      event.preventDefault()
      if (card.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true })
      setOpen(false)
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape)
    }
  }, [open, covered])
  const visit = (row: Item) => {
    setOpen(false)
    navigate(artifactPath({ botId, threadId: parentId, artifactId: THREAD_PREFIX + row.agentId + '/' + row.id }))
  }
  return <section data-bots data-expanded={mounted || undefined} data-thread-scope={focusInside || undefined} aria-label="Threads" className="pointer-events-none absolute inset-x-3 bottom-2.5 z-10 flex h-[calc(100%-18px)] flex-col-reverse items-center gap-1"
    onFocusCapture={() => setFocusInside(true)}
    onMouseDown={event => {
      // Let keyboard users follow settlement focus, but keep a touch user's draft focused.
      if (document.activeElement instanceof HTMLTextAreaElement) {
        event.preventDefault()
        setFocusInside(false)
      }
    }}>
    <span role="status" className="sr-only">{!open && actions.issue ? 'Threads. ' + actions.issue : ''}</span>
    <Button ref={trigger} type="button" variant="bare" data-fallback aria-expanded={open} aria-controls={mounted ? id : undefined} onClick={() => {
      if (!open) setCapacity(botCapacity(rows.length || 2))
      setOpen(!open)
    }} className="pointer-events-auto grid h-11 shrink-0 place-items-center rounded-full focus-visible:underline">
      <span className={cn('flex h-[34px] min-w-28 items-center justify-center gap-1.5 tabular-nums rounded-full border px-3 text-[12.5px] font-medium shadow-[0_3px_15px_#0000001a,0_1px_3px_#0000000a] transition-colors duration-150 dark:shadow-[0_3px_16px_#0006] motion-reduce:transition-none',
        open ? 'border-ink bg-ink text-canvas' : 'border-ink/15 bg-raised text-body')}>
        <I icon={Message01Icon} size={18} />{count ? count + (count === 1 ? ' thread' : ' threads') : busy ? 'Updating…' : rows.length ? 'Settled' : actions.issue ?? 'Retry'}{count > 0 && actions.issue && ' · ' + actions.issue}
      </span>
    </Button>
    {mounted && <div id={id} ref={card} inert={!open}
      style={viewportSize(capacity)}
      onPointerDownCapture={event => { pressed.current = (event.target as Element).closest('button') }}
      onClickCapture={event => {
        // A timer can become Settle under a finger. Keyboard clicks have detail 0.
        if (event.detail > 0 && (event.target as Element).closest('button') !== pressed.current) event.stopPropagation()
        pressed.current = null
      }}
      onPointerCancel={() => { pressed.current = null }}
      className={cn(
        'pointer-events-auto max-h-full min-h-0 [overflow-anchor:none] no-scrollbar w-full max-w-[410px] origin-bottom overflow-x-hidden overflow-y-auto overscroll-contain rounded-lg border border-hair bg-card py-1 shadow-pop',
        'transition-[translate,scale,opacity] duration-200 ease-out motion-reduce:transition-none starting:translate-y-1 starting:scale-[.98] starting:opacity-0',
        closing && 'pointer-events-none translate-y-1 scale-[.98] opacity-0 duration-150 ease-out',
      )}>
        <ThreadViewport card={card} ids={rows.map(row => row.id)} pressed={pressed}>
          {rows.map(row => {
            const face = bots.find(each => each.id === row.agentId)
            if (kept.settling(row)) return <SettledInPlace key={row.id} thread={row.thread} avatar={<BotMark row={row} face={face} />}
              className="mx-1 h-11 pl-2 text-sm" disabled={busy} onReopen={() => reopen([row.thread])} expires={kept.expires(row)} />
            return <Row key={row.id} row={row} face={face} onOpen={() => visit(row)} disabled={busy || blocked.has(row.id)}
              onSettle={() => change({ threads: [{ ...row.thread, mark: row.mark }] })} />
          })}
          {feedback}
        </ThreadViewport>
    </div>}
  </section>
}

function Elapsed({ started }: { started: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return <span className="text-center text-xs tabular-nums">{elapsedLabel(started, now)}</span>
}

function BotMark({ row, face }: { row: Item; face?: Bot }) {
  if (row.to !== 'thread') return <CoderMark coder={row.to} size={24} />
  return face ? <Face bot={face} size={24} snug label={face.name} still /> : <I icon={Robot02Icon} size={24} />
}

export function Row({ row, face, onOpen, disabled, onSettle }: { disabled: boolean; row: Item; face?: Bot; onOpen: () => void; onSettle: () => void }) {
  const status = WORD[row.mark]
  return <div data-bot-row={row.id} className="mx-1 grid grid-cols-[minmax(0,1fr)_4rem] items-center text-mute">
    <Button type="button" variant="bare" data-thread-id={row.id} onClick={onOpen} aria-label={row.title + ': ' + status} className="row flex h-11 min-w-0 items-center gap-2 rounded-lg px-2 hover:bg-hover focus-visible:bg-picked">
      <BotMark row={row} face={face} />
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{row.title}</span>
      <StatusMark mark={row.mark} label="" className="motion-reduce:animate-none" />
    </Button>
    {row.started !== undefined && <Elapsed key={row.started} started={row.started} />}
    {!row.working && <Button type="button" variant="bare" aria-label={'Settle ' + row.title} disabled={disabled} onClick={onSettle} className="h-11 rounded-lg text-center text-[13px] font-medium text-action hover:bg-hover focus-visible:bg-picked disabled:opacity-50">Settle</Button>}
  </div>
}

function viewportSize(capacity: number) {
  return { height: `calc(${capacity * 2.75 + 0.5}rem + 2px)` }
}
