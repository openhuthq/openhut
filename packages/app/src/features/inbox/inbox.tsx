import { useEffect, useRef, useState, type ComponentType } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { ArrowUpRight01Icon } from '@hugeicons/core-free-icons'
import { Face } from '@/components/agent-face'
import { I } from '@/components/kit'
import { threadRoute } from '@/config/paths'
import { CalmEmpty } from '@/components/calm-empty'
import { ErrorNote } from '@/components/error-note'
import { PhoneHeader } from '@/components/push-list'
import { Button } from '@/components/ui/button'
import { keepOrder, openAfter, saidOf, tooLate } from '@/features/inbox/model'
import type { AskKinds } from '@/lib/asks'
import { hold, useHold, type Held } from '@/lib/hold'
import { usePhoneBack } from '@/lib/layout'
import { PHONE, useMedia } from '@/lib/media'
import { useAgents } from '@/lib/queries/agents'
import { HoldAnswer, sendAnswer, useInboxAsks, type Answer } from '@/lib/queries/asks'
import { INBOX_KEY } from '@/lib/query-keys'
import { navigate } from '@/lib/router'
import { notice } from '@/lib/toast'
import { cn } from '@/lib/utils'

type Body = ComponentType<{ agent: Agent; ask: Ask; kinds: AskKinds }>
const FOLD = 'grid transition-[grid-template-rows,margin] duration-[240ms] ease-[cubic-bezier(.2,.85,.25,1)]'

export function Inbox({ kinds, Body }: { kinds: AskKinds; Body: Body }) {
  const client = useQueryClient()
  const asks = useInboxAsks()
  const agents = useAgents().data ?? []
  const phone = useMedia(PHONE)
  const back = usePhoneBack()
  const { held, away, errors } = useHold()
  const page = useRef<HTMLElement>(null)
  const [seen, setSeen] = useState<Ask[]>([])
  const [picked, setPicked] = useState<string | null>()

  const rows = keepOrder({ seen, asks: asks.data ?? [] })
  if (rows !== seen) setSeen(rows)
  const live = new Set((asks.data ?? []).filter((ask) => !away.includes(ask.id)).map((ask) => ask.id))
  const open = openAfter({ order: rows.map((ask) => ask.id), live, open: picked })
  if (open !== picked) setPicked(open)

  useEffect(() => {
    const leave = () => { if (document.visibilityState === 'hidden') void hold.flush() }
    document.addEventListener('visibilitychange', leave)
    addEventListener('pagehide', hold.flush)
    return () => {
      document.removeEventListener('visibilitychange', leave)
      removeEventListener('pagehide', hold.flush)
      void hold.flush()
    }
  }, [])

  const heldId = held?.ask.id
  const focusOpen = () => (page.current?.querySelector<HTMLElement>('[data-inbox-body]:not([inert] *)') ?? page.current)?.focus({ preventScroll: true })
  useEffect(() => {
    const focused = document.activeElement
    if (!heldId || (focused !== document.body && !focused?.closest('[inert]'))) return
    focusOpen()
  }, [heldId])

  const send = async ({ ask, answer }: Held) => {
    try {
      const late = tooLate({ answer, answered: await sendAnswer({ client, agentId: ask.agentId, answer }) })
      if (late) notice({ ...late, failure: true, action: { label: 'Open chat', onClick: () => navigate(threadRoute({ agentId: ask.agentId, threadId: ask.threadId ?? ask.agentId })) } })
    } catch (error) {
      await client.invalidateQueries({ queryKey: INBOX_KEY })
      const listed = client.getQueryData<Ask[]>(INBOX_KEY)?.some((each) => each.id === ask.id)
      if (page.current && listed && !document.activeElement?.matches('input, textarea')) {
        setPicked(ask.id)
        requestAnimationFrame(focusOpen)
      } else notice({ failure: true, title: 'Couldn’t confirm your answer', note: 'Check the question in Inbox before trying again.', action: { label: 'Inbox', onClick: () => navigate('/inbox') } })
      throw error
    }
  }
  const undo = () => {
    setPicked(heldId)
    hold.undo()
    requestAnimationFrame(focusOpen)
  }

  return <section ref={page} tabIndex={-1} aria-label="Inbox" className="relative flex min-w-0 flex-1 flex-col bg-canvas outline-none">
    {phone && <PhoneHeader back label="Inbox" title={<>Inbox{live.size > 0 && <span className="text-sm font-normal text-mute">{live.size}</span>}</>} onClose={back} />}
    <div role="status" className="pointer-events-none absolute inset-x-3 bottom-[calc(var(--safe-bottom,0px)+22px)] z-10 flex justify-center">
      {held && <UndoBar key={held.ask.id} held={held} agent={agents.find((agent) => agent.id === held.ask.agentId)} onUndo={undo} />}
    </div>
    <div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain" onClickCapture={(event) => { if (!hold.settling()) return; event.preventDefault(); event.stopPropagation() }}>
      <ErrorNote message={asks.error?.message} />
      {!phone && (live.size > 0 || !asks.data) && <h1 className="mx-auto mt-[76px] mb-[22px] w-full max-w-[592px] px-8 text-[24px]/[32px] font-semibold tracking-[-.03em]">Inbox {live.size > 0 && <span className="font-normal text-mute tabular-nums">{live.size}</span>}</h1>}
      <div className={cn('mx-auto w-full max-w-[592px] px-4 phone:px-1.5', live.size > 0 && 'pb-[120px]')}>
        {rows.map((ask) => {
          const agent = agents.find((each) => each.id === ask.agentId)
          return agent && <Line key={ask.id} agent={agent} ask={ask} kinds={kinds} Body={Body} gone={!live.has(ask.id)} over={!live.has(ask.id) && !away.includes(ask.id)} open={open === ask.id} error={errors[ask.id]} onToggle={() => setPicked(open === ask.id ? null : ask.id)}
            onAnswer={(answer) => hold.hold({ held: { ask, answer, said: saidOf(answer) }, send })} />
        })}
      </div>
      {asks.data && !live.size && <CaughtUp agents={agents} />}
    </div>
  </section>
}

function Line({ agent, ask, kinds, Body, gone, over, open, error, onToggle, onAnswer }: {
  agent: Agent; ask: Ask; kinds: AskKinds; Body: Body; gone: boolean; over: boolean; open: boolean; error: string | undefined; onToggle: () => void; onAnswer: (answer: Answer) => void
}) {
  const [opened, setOpened] = useState(open)
  if (open && !opened) setOpened(true)
  const Icon = kinds.icons[ask.kind]
  const id = `ask-body-${ask.id}`
  return <article data-moves inert={gone} aria-label={ask.title} className={cn(FOLD, 'transition-[grid-template-rows,margin,opacity,scale]', gone ? 'grid-rows-[0fr] scale-[.98] opacity-0 duration-[400ms]' : 'grid-rows-[1fr]', open && !gone && 'mt-1.5 mb-2.5')}>
    <div className={cn('min-h-0 overflow-hidden rounded-xl border-[0.5px] border-transparent', gone && 'border-0', open && 'border-hair bg-card shadow-[0_1px_2px_oklch(0%_0_0/.04)]')}>
      <div className="flex items-center">
      <Button type="button" variant="bare" data-line aria-expanded={open} aria-controls={id} onClick={onToggle}
        className={cn('flex min-h-14 min-w-0 flex-1 select-none items-center gap-3.5 rounded-xl px-4 py-2.5 text-base phone:px-3.5 phone:text-[17px]', open ? 'font-semibold text-ink' : 'text-body')}>
        {Icon ? <span className="grid size-6 shrink-0 place-items-center"><Icon ask={ask} /></span> : <Face agent={agent} size={32} label={agent.name} className="-mx-1" />}
        <span className="min-w-0 flex-1 text-pretty [overflow-wrap:anywhere]">{ask.title}</span>
        {Icon && <Face agent={agent} size={open ? 32 : 26} label={agent.name} className={open ? undefined : 'mx-[3px]'} />}
      </Button>
      {open && ask.threadId && <a href={threadRoute({ agentId: ask.agentId, threadId: ask.threadId })} className="mr-4 inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md text-xs text-mute no-underline hover:text-ink focus-visible:ring-2 phone:mr-1 phone:size-11 phone:justify-center phone:text-action" title="Open chat"><span className="phone:sr-only">Open chat</span><I icon={ArrowUpRight01Icon} size={12} className="phone:size-5" /></a>}
      </div>
      <div id={id} data-moves inert={!open} className={cn(FOLD, open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
        <div className="min-h-0 overflow-hidden">{opened && !over && <div data-inbox-body tabIndex={-1} className="flex flex-col outline-none gap-1 px-4 pb-4 phone:px-3.5 phone:pb-3.5">
          <HoldAnswer value={onAnswer}><Body agent={agent} ask={ask} kinds={kinds} /></HoldAnswer>
          <ErrorNote message={error && 'Couldn’t confirm your answer. Check the question and try again.'} className="mt-2" />
        </div>}</div>
      </div>
    </div>
  </article>
}

function UndoBar({ held, agent, onUndo }: { held: Held; agent: Agent | undefined; onUndo: () => void }) {
  return <div className="pointer-events-auto relative flex min-h-11 max-w-[460px] animate-[undo-in_.2s_cubic-bezier(.2,.85,.25,1)] items-center gap-3 overflow-hidden rounded-[22px] bg-ink py-2 pr-2 pl-3 text-base text-card phone:text-[16px]">
    {agent && <Face agent={agent} size={28} className="-my-1" />}
    <span className="line-clamp-3 min-w-0 text-pretty [overflow-wrap:anywhere]">{held.said}</span>
    <Button type="button" variant="bare" onClick={onUndo} className="h-8 shrink-0 rounded-full px-2.5 font-semibold phone:h-11">Undo</Button>
    <i aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 pointer-coarse:hidden origin-left animate-[undo-left_5s_linear_forwards] bg-current opacity-45" />
  </div>
}

function CaughtUp({ agents }: { agents: Agent[] }) {
  return <CalmEmpty className="mt-[22vh] pb-20" title="Nothing needs you right now" line="Questions and approvals from your agents will show up here." faces={agents.slice(0, 3).map((agent) => <Face key={agent.id} agent={agent} size={26} snug />)} />
}
