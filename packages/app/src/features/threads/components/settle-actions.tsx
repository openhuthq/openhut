import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/confirm-button'
import { Feedback } from '@/components/feedback'
import { recoveryKey, type Action } from '@/db/settlement-cache'
import { useSettle, useSettlementProblems } from '@/db/threads'
import { shownTitle } from '@/features/threads/thread-row'
import { busyNow } from '@/db/presence'
import { canSettle, settlementTarget, running, EMPTY, failureGroups, keepSettled, needsWarning, pendingChange, recoveryProblems, settlementAction, SETTLED_MS, type Outcome, type Recovery, type Target } from '@/db/settle'
import { cn } from '@/lib/utils'

type Surface = { phoneList?: boolean; agentId?: string; parentId?: string; onChange?: (outcome: Outcome) => void; active?: Target[]; open?: Target[]; archived?: Target[] }

const BUTTON = 'h-8 shrink-0 text-caption focus-visible:underline phone:h-11 phone:text-[15px] phone:text-action'
const PANEL = 'flex shrink-0 flex-wrap items-center justify-between gap-x-3 px-3 py-1 text-sm'

function describe(threads: Target[]) {
  return threads.length === 1 ? shownTitle(threads[0].title) : `${threads.length} threads`
}

function restoreFocus({ scope, id, bulk, error }: { scope: Element; id?: string; bulk: boolean; error: boolean }) {
  const match = id && `[data-thread-id="${CSS.escape(id)}"]`
  const target = error ? '[data-retry]' : '[data-recover]'
  const visible = (selector: string) => [...scope.querySelectorAll<HTMLElement>(selector)].find(visibleControl)
  const row = match && visible(match)
  const action = visible(target)
  const first = visible('[data-thread-id], [data-retry], [data-pick]') ?? visible('[data-fallback], [data-phone-nav], button[aria-label="Close"]')
  const next = error || bulk ? action || row || first : row || action || first
  next?.focus({ preventScroll: true })
}

export function useSettleActions({ phoneList, agentId: botId, parentId, onChange, active: live, open, archived }: Surface) {
  const client = useQueryClient()
  const prefix = useId()
  const scopeId = parentId ? 'tracked:' + parentId : 'list:' + (botId ?? 'all')
  const key = recoveryKey(scopeId)
  const failures = useSettlementProblems()
  const { data: state } = useQuery({ queryKey: key, queryFn: () => EMPTY, initialData: EMPTY, enabled: false, gcTime: Infinity })
  const save = useSettle(scopeId)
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
  const unavailable = new Set(open?.filter(row => !settlementTarget(row, botId) || running(row, busyNow(row.id))).map(row => row.id))
  const present = new Set([...(live ?? []), ...(open ?? []), ...(archived ?? [])].map(row => row.id))
  const eligible = new Set(open?.filter(row => !unavailable.has(row.id)).map(row => row.id))
  const problems = recoveryProblems({
    failures: failures.filter(item => !item.settled || settlementTarget(item.thread, botId)),
    scope: scopeId, visible: present, eligible,
  })
  const blocked = new Set([...unavailable, ...problems.map(item => item.thread.id)])
  const visible = (thread: Target) => !blocked.has(thread.id) && !open?.some((row) => row.id === thread.id) && (!archived || archived.some((row) => row.id === thread.id))
  const recent = state.recent.filter(row => visible(row) && (row.expires ?? 0) > Date.now())
  const batch = state.batch.filter(visible)
  useLayoutEffect(() => {
    const target = focusAfter.current
    if (!target || busy) return
    focusAfter.current = undefined
    const scope = anchor.current?.closest('[data-thread-scope], [role="dialog"]')
    if (!scope || anchor.current?.closest('[inert]')) return
    const focus = document.activeElement
    if (focus && focus !== target.active && focus !== document.body && focus !== scope && !focus.matches('[data-thread-menu]')) return
    const restore = () => {
      if (!anchor.current || anchor.current.closest('[inert]')) return
      if (scope.isConnected && (document.activeElement === focus || document.activeElement === document.body || document.activeElement === scope)) restoreFocus({ scope, ...target })
    }
    // When a focused row disappears, the dialog refocuses its popup on the next frame.
    requestAnimationFrame(() => phoneList ? requestAnimationFrame(restore) : restore())
  }, [state, busy, phoneList])

  const run = async (action: Action) => {
    const { threads, settled = true, checkOnly, bulk = false } = action
    const read = () => client.getQueryData<Recovery>(key) ?? EMPTY
    if (!threads.length || read().pending) return
    if (settled && !checkOnly && !canSettle(threads, open, busyNow, botId)) {
      announce({ message: 'The available threads changed. Check the selection and try again.', sequence: read().sequence })
      return
    }
    const verb = settled ? 'Settling' : 'Reopening'
    const pending = checkOnly ? 'Checking thread status…' : `${verb} ${describe(threads)}…`
    client.setQueryData(key, { ...read(), pending, ...pendingChange(action) })
    announce(undefined)
    const active = document.activeElement
    const scope = anchor.current?.closest('[data-thread-scope]')
    const ownedFocus = scope?.contains(active)
    const fallback = scope?.querySelector<HTMLElement>('[data-fallback]')
    const outcome = await save(action)
    const next = read()
    if (!outcome.confirmed.length && !outcome.failed.length && !outcome.unknown.length) return
    if (settled && bulk) onChange?.(outcome)
    const error = !!(outcome.failed.length || outcome.unknown.length)
    if (!error) announce({ message: `${describe(outcome.confirmed)} ${settled ? 'settled' : 'reopened'}.`, sequence: next.sequence })
    if (fallback && ownedFocus && (!anchor.current || anchor.current.closest('[inert]'))) {
      if (document.activeElement === document.body && fallback.isConnected && visibleControl(fallback)) fallback.focus({ preventScroll: true })
      return
    }
    focusAfter.current = { active, bulk, error, id: outcome.confirmed[0]?.id }
  }
  const change = (action: Action) => {
    if (busy) return
    if (settlementAction(action, phoneList) === 'confirm') setWarning(action)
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
      if (pick && visibleControl(pick) && !warning.retry) pick.focus()
      else restoreFocus({ scope, id, bulk: false, error: !!warning.retry })
    })
  }
  const reopen = (threads: Target[]) => change({ threads, settled: false })
  const related = problems.filter((item) => item.operation === state.batchId)
  const failedPicks = related.filter((item) => !item.unknown).map((item) => item.thread.id)
  const unresolved = related.length
  const count = unresolved ? `${batch.length} of ${batch.length + unresolved} settled` : `${batch.length} threads settled`
  const feedback = <>
    <span ref={anchor} role="status" className="sr-only">{state.pending ?? (announcement?.sequence === state.sequence && announcement.message)}</span>
    {warning && <ConfirmDialog open onOpenChange={closeWarning} question={`Settle ${describe(warning.threads)}?`}
      detail="Settling clears shared waiting progress for everyone. Reopening won’t restore it. Pending requests stay open."
      list={warning.threads.length > 1 ? [...new Set(warning.threads.filter(needsWarning).map((thread) => shownTitle(thread.title)))] : undefined}
      action="Settle" onConfirm={() => void run(warning)} />}
    {failureGroups(problems).map((group) => {
      const { operation, settled, unknown, bulk, total } = group[0]
      const threads = group.map(({ thread }) => (settled ? open : archived)?.find((item) => item.id === thread.id) ?? thread)
      const absent = !!group[0].absent
      const checkOnly = unknown || absent
      const verb = settled ? 'settle' : 'reopen'
      const issue = absent && !unknown ? 'Unavailable to settle here' : unknown ? 'Couldn’t check' : `Couldn’t ${verb}`
      const reason = threads.length === 1 ? `${issue} “${describe(threads)}”.` : `${issue} ${describe(threads)}. ${threads.map((item) => shownTitle(item.title)).join(', ')}`
      const remaining = problems.filter((item) => item.operation === operation)
      const showCount = total > 1 && remaining[0] === group[0] && (!settled || remaining.length === total)
      const summary = showCount ? `${total - remaining.length} of ${total} ${settled ? 'settled' : 'reopened'}. ` : ''
      const description = `${prefix}-${operation}-${unknown}-${absent}`
      const label = bulk ? 'Retry failed' : 'Retry'
      return <div key={description} className={PANEL}>
        <Feedback id={description} className="max-h-28 min-w-[45%] flex-1 overflow-y-auto" error message={summary + reason} />
        <Button variant="link" data-retry disabled={busy} aria-busy={busy} aria-describedby={description} className={BUTTON} onClick={() => change({ threads, settled, retry: operation, bulk, checkOnly })}>{checkOnly ? 'Check status' : label}</Button>
      </div>
    })}
    {batch.length > 0 && <div className={PANEL}>
      <span>{batch.length === 1 && !unresolved ? '1 thread settled' : count}</span>
      <Button variant="link" data-recover disabled={busy} className={BUTTON} onClick={() => change({ threads: batch, settled: false, bulk: true })}>Reopen {batch.length}</Button>
    </div>}
  </>
  return { issue: problems.length ? (problems.some(item => item.unknown || item.absent) ? 'Check status' : 'Retry') : undefined, busy, saving: new Set(state.settling), blocked, change, reopen, feedback, batch, settled: recent, failedPicks, hasFeedback: busy || !!problems.length || !!batch.length }
}

const EXIT_MS = 180

export function useInPlace<T>({ rows, idOf, settled, saving }: { saving: Set<string>; rows: T[]; idOf: (row: T) => string; settled: Target[] }) {
  const last = useRef(new Map<string, { row: T; at: number }>())
  const [, refresh] = useState(0)
  const live = new Set(rows.map(idOf))
  const now = Date.now()
  const times = new Map(settled.filter(row => !live.has(row.id) && last.current.has(row.id)).map(row => [row.id, row.expires ?? 0]))
  const pending = [...times.keys()].filter(id => times.get(id)! > now)
  const next = Math.min(...pending.map(id => {
    const until = times.get(id)!
    return until - EXIT_MS > now ? until - EXIT_MS : until
  }))
  const shown = keepSettled({ rows, idOf, last: last.current, settled: new Set([...pending, ...saving]) })
  useLayoutEffect(() => {
    last.current = new Map(shown.map((row, at) => [idOf(row), { row, at }]))
  })
  useEffect(() => {
    if (!Number.isFinite(next)) return
    const timer = setTimeout(() => refresh(n => n + 1), Math.max(0, next - Date.now()))
    return () => clearTimeout(timer)
  }, [next])
  return { rows: shown, settling: (row: T) => saving.has(idOf(row)) || !live.has(idOf(row)), expires: (row: T) => times.get(idOf(row)) }
}

export function visibleControl(node: HTMLElement) {
  if (node.closest('[inert], [hidden], :disabled, [aria-disabled=true], [aria-hidden=true]') || !node.checkVisibility({ visibilityProperty: true })) return false
  const rect = node.getBoundingClientRect()
  const scroll = node.closest('.overflow-y-auto')
  const bounds = scroll?.getBoundingClientRect()
  return rect.bottom > (bounds?.top ?? 0) && rect.top < (bounds?.bottom ?? innerHeight)
}

export function SettledInPlace({ anchored, thread, className, disabled, onReopen, expires, avatar }: { anchored?: boolean; thread: Target; className: string; disabled: boolean; onReopen: () => void; expires?: number; avatar?: ReactNode }) {
  const compact = !!avatar
  const box = useRef<HTMLDivElement>(null)
  const [mounted] = useState(Date.now)
  useLayoutEffect(() => {
    const row = box.current
    return () => {
      if (!row?.contains(document.activeElement) || !expires || Date.now() < expires) return
      const scope = row.closest('[data-thread-scope], [role="dialog"]')
      if (!scope) return
      const y = row.getBoundingClientRect().top
      requestAnimationFrame(() => {
        if (!scope.isConnected || (document.activeElement !== document.body && document.activeElement !== scope)) return
        const options = [...scope.querySelectorAll<HTMLElement>('[data-thread-id], [data-fallback], [data-phone-nav], button[aria-label="Close"]')]
          .filter(visibleControl)
        const nearest = options.sort((a, b) => Math.abs(a.getBoundingClientRect().top - y) - Math.abs(b.getBoundingClientRect().top - y))[0]
        nearest?.focus({ preventScroll: true })
      })
    }
  }, [expires])
  return <div ref={box} data-bot-row={compact ? thread.id : undefined} className={cn('grid grid-rows-[1fr]', !anchored && !compact && expires && expires - Date.now() <= EXIT_MS && 'animate-settled-away motion-reduce:animate-none')}>
    <div className="min-h-0 overflow-hidden">
      <div className={cn(className, 'flex items-center gap-2')}>
        {avatar}
        <span className="min-w-0 flex-1 truncate text-mute">{shownTitle(thread.title)}</span>
        <span aria-hidden className={cn('grid shrink-0 place-items-center text-pass', compact ? 'size-4' : 'size-3.5', expires && expires - mounted < SETTLED_MS - 100 && '[&_svg]:animate-none [&_path]:animate-none')}>
          {expires ? <svg viewBox="0 0 14 14" className="size-3.5 animate-settled-pop motion-reduce:animate-none"><circle cx="7" cy="7" r="7" fill="currentColor" /><path d="M4 7.3 6.2 9.4 10.1 4.9" pathLength="1" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="1" className="animate-settled-tick motion-reduce:animate-none" /></svg> : <span className="size-2 rounded-full bg-mute" />}
        </span>
        <span className={compact ? 'sr-only' : 'shrink-0 text-xs text-mute'}>{expires ? 'Settled' : 'Settling…'}</span>
        <Button variant="link" data-thread-id={thread.id} aria-label={`${expires ? 'Reopen' : 'Settling'} ${shownTitle(thread.title)}`} disabled={disabled} className={cn(BUTTON, 'w-16 text-center', compact && 'h-11 text-action phone:text-caption')} onClick={onReopen}>{expires ? 'Reopen' : 'Saving…'}</Button>
      </div>
    </div>
  </div>
}
