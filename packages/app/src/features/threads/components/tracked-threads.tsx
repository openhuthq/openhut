import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Message01Icon } from '@hugeicons/core-free-icons'
import type { Delegation } from '@openhut/common/threads/delegation.ts'
import { Press } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { usePresence } from '@/lib/motion'
import { busyNow } from '@/db/presence'
import { useDelegations, useSettlementProblems } from '@/db/threads'
import { recoveryKey } from '@/db/settlement-cache'
import { EMPTY, running as isRunning, settlementTarget } from '@/db/settle'
import { ThreadsList, useBotThreads, type BotThreads } from './threads-card'
import { cn } from '@/lib/utils'

type Mark = Delegation['state']
export type Tracked = { activeWork?: boolean; id: string; title: string; agentId: string; mark: Mark; at: string; to: Delegation['to'] }
export const WORD = { needs: 'Needs you', working: 'Working', review: 'In review', done: 'Done' }

export function useTracked({ parentId, enabled }: { parentId: string; enabled: boolean }): Tracked[] | undefined {
  return useDelegations({ parentId, enabled }).data?.map((each) => ({ id: each.id, activeWork: each.activeWork, title: each.title, agentId: each.lead, mark: each.state, at: each.updatedAt, to: each.to }))
}

type Parent = { covered?: boolean; agentId: string; parentId: string }

export function TrackedThreads({ covered, agentId: botId, parentId, onShow }: Parent & { onShow: () => void }) {
  const tracked = useTracked({ parentId, enabled: true })
  const list = useBotThreads(botId, tracked)
  const listScope = 'list:' + botId
  const listState = useQuery({ queryKey: recoveryKey(listScope), queryFn: () => EMPTY, initialData: EMPTY, enabled: false, gcTime: Infinity }).data
  const listProblems = useSettlementProblems().filter(item => item.scope === listScope && settlementTarget(item.thread, botId))
  const listOpen = new Set(list.rows.filter(row => settlementTarget(row.thread, botId) && !isRunning(row.thread, busyNow(row.thread.id))).map(row => row.thread.id))
  const listIssue = listProblems.length ? (listProblems.some(item => item.unknown || (item.settled && !listOpen.has(item.thread.id))) ? 'Check status' : 'Retry') : undefined
  useLayoutEffect(onShow, [onShow])
  return <BotsPill covered={covered} agentId={botId} parentId={parentId} list={list} busy={!!listState.pending} issue={listIssue} />
}

function BotsPill({ covered, agentId: botId, parentId, list, busy, issue }: Parent & { list: BotThreads; busy: boolean; issue?: string }) {
  const [open, setOpen] = useState(false)
  const [focusInside, setFocusInside] = useState(false)
  const { mounted, closing } = usePresence(open)
  const [left, setLeft] = useState(false)
  const [enlarged, setEnlarged] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const pressed = useRef<HTMLButtonElement | null>(null)
  const id = 'bots-' + useId()
  const count = list.rows.length
  const needs = list.needs
  const label = count ? count + (count === 1 ? ' thread' : ' threads') : busy ? 'Updating…' : issue ?? 'Threads'
  const close = () => {
    if (card.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true })
    setOpen(false)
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
      onClick={() => { setLeft(false); if (!open) setEnlarged(false); setOpen(!open) }} className="group/pill pointer-events-auto grid h-11 shrink-0 place-items-center rounded-full focus-visible:no-underline focus-visible:[&:has(svg)]:bg-transparent">
      <span className={cn('flex h-[34px] min-w-28 items-center justify-center gap-1.5 tabular-nums rounded-full border border-ink/15 bg-raised px-3 text-xs font-medium text-body shadow-[0_3px_15px_#0000001a,0_1px_3px_#0000000a] transition-[color,opacity] duration-150 group-hover/pill:text-ink group-focus-visible/pill:outline-2 group-focus-visible/pill:outline-offset-1 group-focus-visible/pill:outline-primary dark:shadow-[0_3px_16px_#0006] motion-reduce:transition-none', open && 'opacity-0')}>
        <I icon={Message01Icon} size={18} />{label}{count > 0 && issue && ' · ' + issue}
        {needs > 0 && <span className="h-4 min-w-4 rounded-full bg-wait px-1 text-center text-[10px]/[16px] font-bold text-ink">{needs}</span>}
      </span>
    </Press>
    {mounted && !left && <div id={id} inert={!open} className={cn('pointer-events-auto relative z-[1] -mb-[43px] flex min-h-0 w-full flex-col transition-[max-width,max-height] duration-300 ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none',
      enlarged ? 'max-h-[min(100%,560px)] max-w-[600px] phone:max-h-[min(100%,660px)]' : 'max-h-[min(100%,336px)] max-w-[380px] pointer-coarse:max-h-[min(100%,376px)]')}
      onClick={event => {
        if (event.defaultPrevented || !(event.target as Element).closest('a[href]')) return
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
          'relative flex min-h-0 flex-col overflow-hidden rounded-xl border border-hair bg-card',
          'transition-[clip-path] duration-300 ease-[cubic-bezier(.32,.72,0,1)] [clip-path:inset(0_round_12px)] motion-reduce:transition-none starting:[clip-path:inset(calc(100%-34px)_calc(50%-60px)_0_round_17px)]',
          closing && 'pointer-events-none duration-150 ease-in [clip-path:inset(calc(100%-34px)_calc(50%-60px)_0_round_17px)]',
        )}>
        <div className={cn('flex min-h-0 flex-col transition-[opacity,translate] delay-50 duration-200 ease-out motion-reduce:transition-none starting:translate-y-2 starting:opacity-0', closing && 'opacity-0 delay-0 duration-100')}>
          <ThreadsList botId={botId} threadId={parentId} list={list} enlarged={enlarged} onEnlarge={setEnlarged} onClose={close} />
        </div>
      </div>
    </div>}
  </section>
}
