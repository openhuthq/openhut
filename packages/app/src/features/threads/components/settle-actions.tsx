import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/confirm-button'
import { Feedback } from '@/components/feedback'
import { THREAD_RECOVERY_KEY } from '@/lib/query-keys'
import { useSettle } from '@/features/threads/api/threads'
import { shownTitle } from '@/features/threads/sidebar'
import { EMPTY, failureGroups, keepSettled, needsWarning, recover, type Change, type Outcome, type Recovery, type Target } from '@/features/threads/settle'
import { cn } from '@/lib/utils'

type Action = Change & { bulk?: boolean; retry?: number }
type Surface = { phoneList?: boolean; agentId?: string; parentId?: string; onChange?: (outcome: Outcome) => void; open?: Target[]; archived?: Target[] }

const BUTTON = 'h-8 shrink-0 text-[13px] focus-visible:underline phone:h-11 phone:text-[15px] phone:text-action'
const PANEL = 'flex shrink-0 flex-wrap items-center justify-between gap-x-3 px-3 py-1 text-sm'

function describe(threads: Target[]) {
  return threads.length === 1 ? shownTitle(threads[0].title) : `${threads.length} threads`
}

function restoreFocus({ scope, id, bulk, error }: { scope: Element; id?: string; bulk: boolean; error: boolean }) {
  const match = id && `[data-thread-id="${CSS.escape(id)}"]`
  const target = error ? '[data-retry]' : '[data-recover]'
  const row = match && scope.querySelector<HTMLElement>(match)
  const action = scope.querySelector<HTMLElement>(target)
  const first = scope.querySelector<HTMLElement>('[data-thread-id], [data-fallback], [data-retry], [data-pick]')
  const next = error || bulk ? action || row || first : row || action || first
  next?.focus()
}

export function useSettleActions({ phoneList, agentId, parentId, onChange, open, archived }: Surface) {
  const client = useQueryClient()
  const prefix = useId()
  const tracked = !!parentId
  const key = [...THREAD_RECOVERY_KEY, tracked ? 'tracked' : 'list', parentId ?? agentId ?? 'all']
  const { data: state } = useQuery({ queryKey: key, queryFn: () => EMPTY, initialData: EMPTY, enabled: false, gcTime: Infinity })
  const save = useSettle()
  const [warning, setWarning] = useState<Action>()
  const [announcement, announce] = useState<{ message: string; sequence: number }>()
  useEffect(() => {
    if (!announcement) return
    const timer = setTimeout(() => announce(undefined), 3000)
    return () => clearTimeout(timer)
  }, [announcement])
  const anchor = useRef<HTMLSpanElement>(null)
  const focusAfter = useRef<{ active: Element | null; bulk: boolean; error: boolean; id?: string }>(undefined)
  const busy = !!state.pending
  const problems = state.failures.filter(({ thread, settled, unknown }) => {
    // The phone pill only passes eligible tasks. Never offer a stale retry after work resumes.
    if (tracked) return open?.some(item => item.id === thread.id)
    return unknown || (settled ? !archived?.some((item) => item.id === thread.id) : !open?.some((item) => item.id === thread.id))
  })
  const blocked = new Set(problems.map((item) => item.thread.id))
  const visible = (thread: Target) => !blocked.has(thread.id) && !open?.some((row) => row.id === thread.id) && (!archived || archived.some((row) => row.id === thread.id))
  const recent = state.recent.filter((thread) => visible(thread) || (!!archived && archived.some((row) => row.id === thread.id)))
  const batch = state.batch.filter(visible)
  useLayoutEffect(() => {
    const target = focusAfter.current
    if (!target || busy) return
    focusAfter.current = undefined
    const scope = anchor.current?.closest('[data-thread-scope], [role="dialog"]')
    if (!scope || scope.closest('[inert]')) return
    const focus = document.activeElement
    if (focus && focus !== target.active && focus !== document.body && focus !== scope && !focus.matches('[data-thread-menu]')) return
    const restore = () => {
      if (scope.isConnected && (document.activeElement === focus || document.activeElement === document.body || document.activeElement === scope)) restoreFocus({ scope, ...target })
    }
    // When a focused row disappears, the dialog refocuses its popup on the next frame.
    requestAnimationFrame(() => phoneList ? requestAnimationFrame(restore) : restore())
  }, [state, busy, phoneList])

  const run = async (action: Action) => {
    const { threads, settled = true, checkOnly, bulk = false, retry } = action
    const read = () => client.getQueryData<Recovery>(key) ?? EMPTY
    if (!threads.length || read().pending) return
    const verb = settled ? 'Settling' : 'Reopening'
    const pending = checkOnly ? 'Checking thread status…' : `${verb} ${describe(threads)}…`
    client.setQueryData(key, { ...read(), pending })
    announce(undefined)
    const active = document.activeElement
    const outcome = await save(action)
    const next = recover({ before: read(), outcome, settled, bulk, retry, tracked })
    client.setQueryData(key, next)
    if (settled && bulk) onChange?.(outcome)
    const error = !!(outcome.failed.length || outcome.unknown.length)
    if (!error) announce({ message: `${describe(outcome.confirmed)} ${settled ? 'settled' : 'reopened'}.`, sequence: next.sequence })
    focusAfter.current = { active, bulk, error, id: outcome.confirmed[0]?.id }
  }
  const change = (action: Action) => {
    if (busy) return
    const unknown = state.failures.filter((item) => item.unknown && action.threads.some((thread) => thread.id === item.thread.id))
    if (unknown.length && !action.checkOnly) {
      void run({ threads: unknown.filter((item) => item.operation === unknown[0].operation).map((item) => item.thread), settled: unknown[0].settled, bulk: unknown[0].bulk, retry: unknown[0].operation, checkOnly: true })
      return
    }
    const direct = phoneList && !action.bulk && action.threads.length === 1
    if (!direct && action.settled !== false && !action.checkOnly && action.threads.some(needsWarning)) setWarning(action)
    else void run(action)
  }
  const closeWarning = (show: boolean) => {
    if (show || !warning) return
    setWarning(undefined)
    if (client.getQueryData<Recovery>(key)?.pending) return
    requestAnimationFrame(() => {
      const scope = anchor.current?.closest('[data-thread-scope], [role="dialog"]')
      if (!scope) return
      const id = warning.threads.find(needsWarning)?.id
      const pick = id && scope.querySelector<HTMLElement>(`[data-pick="${CSS.escape(id)}"]`)
      if (pick && !warning.retry) pick.focus()
      else restoreFocus({ scope, id, bulk: false, error: !!warning.retry })
    })
  }
  const reopen = (threads: Target[]) => change({ threads, settled: false })
  const related = problems.filter((item) => item.operation === state.batchId)
  const failedPicks = related.filter((item) => !item.unknown).map((item) => item.thread.id)
  const unresolved = related.length
  const count = unresolved ? `${batch.length} of ${batch.length + unresolved} settled` : `${batch.length} threads settled`
  const feedback = <>
    <span ref={anchor} role="status" className="sr-only">{!busy && announcement?.sequence === state.sequence && announcement.message}</span>
    {warning && <ConfirmDialog open onOpenChange={closeWarning} question={`Settle ${describe(warning.threads)}?`}
      detail="Settling clears any waiting status for everyone. Reopening won’t restore it."
      list={warning.threads.length > 1 ? [...new Set(warning.threads.filter(needsWarning).map((thread) => shownTitle(thread.title)))] : undefined}
      action="Settle" onConfirm={() => void run(warning)} />}
    {busy && <Feedback className={tracked ? 'sr-only' : PANEL} message={state.pending} />}
    {!busy && failureGroups(problems).map((group) => {
      const { operation, settled, unknown, bulk, total } = group[0]
      const threads = group.map(({ thread }) => (settled ? open : archived)?.find((item) => item.id === thread.id) ?? thread)
      const verb = settled ? 'settle' : 'reopen'
      const issue = unknown ? 'Couldn’t check' : `Couldn’t ${verb}`
      const reason = threads.length === 1 ? `${issue} “${describe(threads)}”.` : `${issue} ${describe(threads)}. ${threads.map((item) => shownTitle(item.title)).join(', ')}`
      const remaining = problems.filter((item) => item.operation === operation)
      const showCount = total > 1 && remaining[0] === group[0] && (!settled || remaining.length === total)
      const summary = showCount ? `${total - remaining.length} of ${total} ${settled ? 'settled' : 'reopened'}. ` : ''
      const description = `${prefix}-${operation}-${unknown}`
      const label = bulk ? 'Retry failed' : 'Retry'
      return <div key={`${operation}-${unknown}`} className={PANEL}>
        <Feedback id={description} className="max-h-28 min-w-[45%] flex-1 overflow-y-auto" error message={summary + reason} />
        <Button type="button" variant="link" data-retry aria-describedby={description} className={BUTTON} onClick={() => change({ threads, settled, retry: operation, bulk, checkOnly: unknown })}>{unknown ? 'Check status' : label}</Button>
      </div>
    })}
    {!busy && batch.length > 0 && <div className={PANEL}>
      <span>{batch.length === 1 && !unresolved ? '1 thread settled' : count}</span>
      <Button type="button" variant="link" data-recover className={BUTTON} onClick={() => change({ threads: batch, settled: false, bulk: true })}>Reopen {batch.length}</Button>
    </div>}
  </>
  return { busy, blocked, change, reopen, feedback, settled: [...recent, ...batch], failedPicks, hasFeedback: busy || !!problems.length || !!batch.length }
}

const SETTLED_MS = 2500

export function useInPlace<T>({ rows, idOf, settled }: { rows: T[]; idOf: (row: T) => string; settled: Target[] }) {
  const last = useRef(new Map<string, { row: T; at: number }>())
  const [gone, setGone] = useState<string[]>([])
  const live = new Set(rows.map(idOf))
  if (gone.some((id) => live.has(id))) setGone(gone.filter((id) => !live.has(id)))
  const shown = keepSettled({ rows, idOf, last: last.current, settled: new Set(settled.map((thread) => thread.id).filter((id) => !gone.includes(id))) })
  shown.forEach((row, at) => last.current.set(idOf(row), { row, at }))
  return { rows: shown, settling: (row: T) => !live.has(idOf(row)), leave: (id: string) => setGone((list) => [...list, id]) }
}

export function SettledInPlace({ thread, className, disabled, onReopen, onGone }: { thread: Target; className: string; disabled: boolean; onReopen: () => void; onGone: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const timer = setTimeout(() => {
      const scope = box.current?.contains(document.activeElement) && box.current.closest('[data-thread-scope], [role="dialog"]')
      onGone(thread.id)
      if (scope) requestAnimationFrame(() => scope.querySelector<HTMLElement>('[data-thread-id], [data-fallback]')?.focus())
    }, SETTLED_MS)
    return () => clearTimeout(timer)
  }, [thread.id])
  return <div ref={box} className="grid animate-settled-away grid-rows-[1fr] motion-reduce:animate-none">
    <div className="min-h-0 overflow-hidden">
      <div className={cn(className, 'flex items-center gap-2')}>
        <span aria-hidden className="relative grid size-3.5 shrink-0 place-items-center text-[#1f9d5c]">
          <i className="absolute inset-0 animate-settled-ring rounded-full border border-current opacity-0 motion-reduce:hidden" />
          <svg viewBox="0 0 14 14" className="size-3.5 animate-settled-pop motion-reduce:animate-none"><circle cx="7" cy="7" r="7" fill="currentColor" /><path d="M4 7.3 6.2 9.4 10.1 4.9" pathLength="1" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="1" className="animate-settled-tick motion-reduce:animate-none" /></svg>
        </span>
        <span className="min-w-0 flex-1 truncate text-mute">{shownTitle(thread.title)}</span>
        <span className="shrink-0 text-xs text-mute">Settled</span>
        <Button type="button" variant="link" data-thread-id={thread.id} aria-label={`Reopen ${shownTitle(thread.title)}`} disabled={disabled} className="h-8 shrink-0 text-[13px] focus-visible:underline phone:h-11 phone:text-[15px] phone:text-action" onClick={onReopen}>Reopen</Button>
      </div>
    </div>
  </div>
}
