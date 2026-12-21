import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Message01Icon, Robot02Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Delegation } from '@openhut/common/threads/delegation.ts'
import { Button, Press } from '@/components/ui/button'
import { ListRow } from '@/components/rows'
import { Face } from '@/components/bot-face'
import { I } from '@/components/ui/icon'
import { StatusMark } from '@/components/status-mark'
import { CoderMark } from '@/components/coder-mark'
import { artifactPath, THREAD_PREFIX } from '@/config/paths'
import { useBots } from '@/db/bots'
import { usePresence } from '@/lib/motion'
import type { SourcedThread } from '@/lib/places'
import { navigate } from '@/lib/router'
import { PHONE, useMedia } from '@/lib/media'
import { busyNow, useLiveVersion } from '@/db/presence'
import { useDelegations, useSettlementProblems, useThreads } from '@/db/threads'
import { recoveryKey } from '@/db/settlement-cache'
import { rowStatus, shownTitle } from '@/features/threads/thread-row'
import { SettledInPlace, useInPlace, useSettleActions } from '@/features/threads/components/settle-actions'
import { EMPTY, running as isRunning, settlementTarget } from '@/db/settle'
import { ThreadViewport } from './thread-viewport'
import { elapsedLabel } from '../bot-viewport'
import { ThreadsList, useBotThreads, type BotThreads } from './threads-card'
import { cn } from '@/lib/utils'

type Mark = Delegation['state']
export type Tracked = { activeWork?: boolean; id: string; title: string; agentId: string; mark: Mark; at: string; to: Delegation['to'] }
export const WORD = { needs: 'Needs you', working: 'Working', review: 'In review', done: 'Done' }

export function useTracked({ parentId, enabled }: { parentId: string; enabled: boolean }): Tracked[] | undefined {
  return useDelegations({ parentId, enabled }).data?.map((each) => ({ id: each.id, activeWork: each.activeWork, title: each.title, agentId: each.lead, mark: each.state, at: each.updatedAt, to: each.to }))
}

const RECENT = 10 * 60_000
type Item = Tracked & { thread: Pick<SourcedThread, 'id' | 'agentId' | 'title' | 'archived' | 'snoozedUntil' | 'turns' | 'activeTurn' | 'status' | 'waiting' | 'createdAt'> & { to?: Delegation['to'] }; started?: number; working: boolean }
const runOf = (row: Tracked): Item['thread'] => ({ id: row.id, to: row.to, agentId: row.agentId, title: row.title, archived: false, snoozedUntil: null, turns: [], activeTurn: null, status: null, waiting: false, createdAt: row.at })

export function botRows(tracked: Tracked[], threads: SourcedThread[], now: number): Item[] {
  // The parent query establishes the delegation kind. The open list adds member state and live turns.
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

function trackedTarget(row: Item, botId: string) {
  return row.to === 'thread' && row.id === row.thread.id && row.agentId === botId && settlementTarget(row.thread, botId)
}

type Parent = { covered?: boolean; agentId: string; parentId: string }

export function TrackedThreads({ covered, agentId: botId, parentId, onShow }: Parent & { onShow: () => void }) {
  const tracked = useTracked({ parentId, enabled: true })
  const threads = useThreads().data
  useLiveVersion()
  const [, refresh] = useState(0)
  const live = botRows(tracked ?? [], threads ?? [], Date.now())
  const own = live.filter(row => trackedTarget(row, botId))
  const actions = useSettleActions({
    phoneList: useMedia(PHONE), agentId: botId, parentId,
    active: own.map(row => row.thread),
    open: own.filter(row => !row.working).map(row => ({ ...row.thread, mark: row.mark })),
  })
  const kept = useInPlace({ rows: live, idOf: row => row.id, settled: actions.settled, saving: actions.saving })
  const list = useBotThreads(botId, tracked)
  const listScope = 'list:' + botId
  const listState = useQuery({ queryKey: recoveryKey(listScope), queryFn: () => EMPTY, initialData: EMPTY, enabled: false, gcTime: Infinity }).data
  const listProblems = useSettlementProblems().filter(item => item.scope === listScope && (!item.settled || settlementTarget(item.thread, botId)))
  const listOpen = new Set(list.rows.filter(row => settlementTarget(row.thread, botId) && !isRunning(row.thread, busyNow(row.thread.id))).map(row => row.thread.id))
  const listRecent = listState.recent.some(row => (row.expires ?? 0) > Date.now() && !list.rows.some(item => item.thread.id === row.id))
  const listHasFeedback = !!listState.pending || listProblems.length > 0 || listRecent
  const listIssue = listProblems.length ? (listProblems.some(item => item.unknown || (item.settled && !listOpen.has(item.thread.id))) ? 'Check status' : 'Retry') : undefined
  const inList = new Set(list.rows.map(row => row.thread.id))
  const rows = kept.rows.filter(row => !inList.has(row.id))
  // A fast replacement can remove and restore the pill between viewport resize notifications.
  const visible = list.rows.length > 0 || rows.length > 0 || actions.hasFeedback || listHasFeedback
  useLayoutEffect(() => { if (visible) onShow() }, [visible, onShow])
  const expires = Math.min(...live.filter(row => row.mark === 'done').map(row => Date.parse(row.at) + RECENT))
  useEffect(() => {
    if (!Number.isFinite(expires)) return
    const timer = setTimeout(() => refresh(n => n + 1), Math.max(0, expires - Date.now()))
    return () => clearTimeout(timer)
  }, [expires])
  return visible ? <BotsPill covered={covered} agentId={botId} parentId={parentId} rows={rows} list={list} listBusy={!!listState.pending} listIssue={listIssue} actions={actions} kept={kept} /> : null
}

function BotsPill({ covered, agentId: botId, parentId, rows, list, listBusy, listIssue, actions, kept }: Parent & { rows: Item[]; list: BotThreads; listBusy: boolean; listIssue?: string; actions: ReturnType<typeof useSettleActions>; kept: ReturnType<typeof useInPlace<Item>> }) {
  const bots = useBots().data ?? []
  const [open, setOpen] = useState(false)
  const [focusInside, setFocusInside] = useState(false)
  const { mounted, closing } = usePresence(open)
  const [left, setLeft] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const pressed = useRef<HTMLButtonElement | null>(null)
  const id = 'bots-' + useId()
  const { busy, blocked, change, reopen, feedback } = actions
  const issue = listIssue ?? actions.issue
  const pillBusy = listBusy || busy
  useLayoutEffect(() => {
    if (open && issue && card.current) card.current.scrollTop = card.current.scrollHeight
  }, [open])
  const count = list.rows.length + rows.filter(row => !kept.settling(row)).length
  const needs = list.needs + rows.filter(row => row.mark === 'needs').length
  const label = count ? count + (count === 1 ? ' thread' : ' threads') : pillBusy ? 'Updating…' : issue ?? 'Settled'
  const close = () => {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }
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
      if (!trigger.current?.contains(target) && !card.current?.contains(target) && !target.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) setOpen(false)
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
    setLeft(true)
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
    <span role="status" className="sr-only">{!open && issue ? 'Threads. ' + issue : ''}</span>
    <Press ref={trigger} data-fallback aria-expanded={open} aria-controls={mounted ? id : undefined} aria-label={label + (needs ? `, ${needs} need${needs === 1 ? 's' : ''} you` : '') + (count > 0 && issue ? ', ' + issue : '')}
      onClick={() => { setLeft(false); setOpen(!open) }} className="group/pill pointer-events-auto grid h-11 shrink-0 place-items-center rounded-full focus-visible:underline">
      <span className={cn('flex h-[34px] min-w-28 items-center justify-center gap-1.5 tabular-nums rounded-full border border-ink/15 bg-raised px-3 text-xs font-medium text-body shadow-[0_3px_15px_#0000001a,0_1px_3px_#0000000a] transition-[color,opacity] duration-150 group-hover/pill:text-ink dark:shadow-[0_3px_16px_#0006] motion-reduce:transition-none', open && 'opacity-0')}>
        <I icon={Message01Icon} size={18} />{label}{count > 0 && issue && ' · ' + issue}
        {needs > 0 && <span className="h-4 min-w-4 rounded-full bg-wait px-1 text-center text-[10px]/[16px] font-bold text-ink">{needs}</span>}
      </span>
    </Press>
    {mounted && !left && <div id={id} inert={!open} className="pointer-events-auto relative z-[1] -mb-[43px] flex max-h-full min-h-0 w-full max-w-[380px] flex-col"
      onClick={event => {
        if (!(event.target as Element).closest('a[href]')) return
        setLeft(true)
        setOpen(false)
      }}>
      <div aria-hidden className={cn('absolute inset-0 rounded-xl shadow-[0_12px_32px_#0000002e] transition-opacity delay-150 duration-200 motion-reduce:transition-none starting:opacity-0 dark:shadow-[0_16px_40px_#00000080]', closing && 'opacity-0 delay-0 duration-75')} />
      <div ref={card}
        onPointerDownCapture={event => {
          pressed.current = card.current?.contains(event.target as Node) ? (event.target as Element).closest('button') : null
        }}
        onClickCapture={event => {
          // A timer can become Settle under a finger. Keyboard clicks have detail 0.
          if (event.detail > 0 && card.current?.contains(event.target as Node) && (event.target as Element).closest('button') !== pressed.current) event.stopPropagation()
          pressed.current = null
        }}
        onPointerCancel={() => { pressed.current = null }}
        className={cn(
          'no-scrollbar relative min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain rounded-xl border border-hair bg-card [overflow-anchor:none]',
          'transition-[clip-path] duration-300 ease-[cubic-bezier(.32,.72,0,1)] [clip-path:inset(0_round_12px)] motion-reduce:transition-none starting:[clip-path:inset(calc(100%-34px)_calc(50%-60px)_0_round_17px)]',
          closing && 'pointer-events-none duration-150 ease-in [clip-path:inset(calc(100%-34px)_calc(50%-60px)_0_round_17px)]',
        )}>
        <div className={cn('transition-[opacity,translate] delay-50 duration-200 ease-out motion-reduce:transition-none starting:translate-y-2 starting:opacity-0', closing && 'opacity-0 delay-0 duration-100')}>
          <ThreadsList botId={botId} threadId={parentId} list={list} onClose={close} />
          {(rows.length > 0 || actions.hasFeedback) && <div className="border-t-[0.5px] border-hair pt-1 pb-1.5">
            {rows.length > 0 && <h3 className="m-0 mt-2 mb-1 px-4.5 text-caption font-medium">From this chat</h3>}
            <ThreadViewport ids={rows.map(row => row.id)} pressed={pressed}>
              {rows.map(row => {
                const face = bots.find(each => each.id === row.agentId)
                if (kept.settling(row)) return <SettledInPlace key={row.id} thread={row.thread} avatar={<BotMark row={row} face={face} />}
                  className="mx-1 h-11 pl-2 text-sm" disabled={busy} onReopen={() => reopen([row.thread])} expires={kept.expires(row)} />
                return <Row key={row.id} botId={botId} row={row} face={face} onOpen={() => visit(row)} disabled={busy || blocked.has(row.id)}
                  onSettle={() => change({ threads: [{ ...row.thread, mark: row.mark }] })} />
              })}
              {feedback}
            </ThreadViewport>
          </div>}
        </div>
      </div>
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

export function Row({ botId, row, face, onOpen, disabled, onSettle }: { botId: string; disabled: boolean; row: Item; face?: Bot; onOpen: () => void; onSettle: () => void }) {
  const status = WORD[row.mark]
  const settle = !row.working && trackedTarget(row, botId)
  return <div data-bot-row={row.id} className={cn('mx-1 grid items-center rounded-lg text-mute hover:bg-hover active:bg-mid', (settle || row.working) && 'grid-cols-[minmax(0,1fr)_4rem]')}>
    <ListRow data-thread-id={row.id} onClick={onOpen} aria-label={row.title + ': ' + status} className="row hover:bg-transparent">
      <BotMark row={row} face={face} />
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{row.title}</span>
      <StatusMark mark={row.mark} label="" className="motion-reduce:animate-none" />
    </ListRow>
    {row.started !== undefined && <Elapsed key={row.started} started={row.started} />}
    {settle && <Button variant="link" size="default" aria-label={'Settle ' + row.title} disabled={disabled} onClick={onSettle}>Settle</Button>}
  </div>
}
