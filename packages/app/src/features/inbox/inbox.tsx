import { useEffect, useRef, useState, type ComponentType } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { KanbanIcon, Message01Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { Face } from '@/components/agent-face'
import { ErrorNote } from '@/components/error-note'
import { I } from '@/components/kit'
import { BackButton } from '@/components/push-list'
import { Button } from '@/components/ui/button'
import { Beach } from '@/features/inbox/beach'
import { keepOrder, openAfter, saidOf, tooLate } from '@/features/inbox/model'
import type { AskKinds } from '@/lib/asks'
import { hold, useHold, type Held } from '@/lib/hold'
import { usePhoneBack } from '@/lib/layout'
import { PHONE, useMedia } from '@/lib/media'
import { useAgents } from '@/lib/queries/agents'
import { HoldAnswer, sendAnswer, useInboxAsks, type Answer } from '@/lib/queries/asks'
import { INBOX_KEY } from '@/lib/query-keys'
import { plainError, toastFailed } from '@/lib/toast'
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
  const focusOpen = () => (page.current?.querySelector<HTMLElement>('[data-line][aria-expanded=true]') ?? page.current)?.focus({ preventScroll: true })
  useEffect(() => {
    const focused = document.activeElement
    if (!heldId || (focused !== document.body && !focused?.closest('[inert]'))) return
    focusOpen()
  }, [heldId])

  const send = async ({ ask, answer }: Held) => {
    try {
      const late = tooLate({ answer, answered: await sendAnswer({ client, agentId: ask.agentId, answer }) })
      if (late) toastFailed(late.title, late.note)
    } catch (error) {
      const listed = client.getQueryData<Ask[]>(INBOX_KEY)?.some((each) => each.id === ask.id)
      if (page.current && listed && !document.activeElement?.matches('input, textarea')) {
        setPicked(ask.id)
        requestAnimationFrame(focusOpen)
      } else toastFailed(`Not sent: ${ask.title}`, error instanceof Error ? plainError(error.message) : undefined)
      throw error
    }
  }
  const undo = () => {
    setPicked(heldId)
    hold.undo()
    requestAnimationFrame(focusOpen)
  }

  return <section ref={page} tabIndex={-1} aria-label="Inbox" className="relative flex min-w-0 flex-1 flex-col bg-card outline-none">
    {phone && <BackButton label="Home" onBack={back} />}
    <div role="status" className="pointer-events-none absolute inset-x-3 bottom-[calc(var(--safe-bottom,0px)+22px)] z-10 flex justify-center">
      {held && <UndoBar key={held.ask.id} held={held} agent={agents.find((agent) => agent.id === held.ask.agentId)} onUndo={undo} />}
    </div>
    <div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain" onClickCapture={(event) => { if (!hold.settling()) return; event.preventDefault(); event.stopPropagation() }}>
      <ErrorNote message={asks.error?.message} />
      {(live.size > 0 || !asks.data) && <h1 className="mx-auto mt-[76px] mb-[22px] w-full max-w-[592px] px-8 text-[32px]/[1.1] font-semibold tracking-[-.03em] phone:mt-1.5 phone:mb-3 phone:px-5 phone:text-[34px]">Inbox {live.size > 0 && <span className="font-normal text-mute tabular-nums">{live.size}</span>}</h1>}
      <div className={cn('mx-auto w-full max-w-[592px] px-4 phone:px-1.5', live.size > 0 && 'pb-[120px]')}>
        {rows.map((ask) => {
          const agent = agents.find((each) => each.id === ask.agentId)
          return agent && <Line key={ask.id} agent={agent} ask={ask} kinds={kinds} Body={Body} gone={!live.has(ask.id)} over={!live.has(ask.id) && !away.includes(ask.id)} open={open === ask.id} error={errors[ask.id]} onToggle={() => setPicked(open === ask.id ? null : ask.id)}
            onAnswer={(answer) => hold.hold({ held: { ask, answer, said: saidOf(answer) }, send })} />
        })}
      </div>
      {asks.data && !live.size && <div className="m-auto flex w-full flex-col items-center pb-10 text-center">
        <Beach agents={agents} playing={!held} />
        <h1 className="mt-[18px] mb-0.5 text-[26px] font-semibold tracking-[-.025em]">All done</h1>
        <p className="m-0 text-[14.5px] text-mute phone:text-[16px]">Nothing needs you right now.</p>
      </div>}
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
  return <article data-moves inert={gone} aria-label={ask.title} className={cn(FOLD, gone ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]', open && !gone && 'mt-1.5 mb-2.5')}>
    <div className={cn('min-h-0 overflow-hidden rounded-2xl', open && 'bg-sidebar')}>
      <Button type="button" variant="bare" data-line aria-expanded={open} aria-controls={id} onClick={onToggle}
        className={cn('flex min-h-14 w-full select-none items-center gap-3.5 rounded-2xl px-4 py-2.5 text-[15.5px]/[1.35] outline-offset-[-3px] phone:min-h-[62px] phone:px-3.5 phone:text-[17px]', open ? 'font-semibold text-ink' : 'text-body')}>
        <span className="grid size-6 shrink-0 place-items-center">{Icon ? <Icon ask={ask} /> : <I icon={Message01Icon} size={20} />}</span>
        <span className="min-w-0 flex-1 text-pretty [overflow-wrap:anywhere]">{ask.title}</span>
        <Face agent={agent} size={open ? 32 : 26} label={agent.name} className={open ? undefined : 'mx-[3px]'} />
      </Button>
      <div id={id} data-moves inert={!open} className={cn(FOLD, open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
        <div className="min-h-0 overflow-hidden">{opened && !over && <div className="flex flex-col gap-1 pr-4 pb-4 pl-[54px] phone:px-3.5 phone:pb-3.5">
          {ask.task && <a href={`/tasks/${encodeURIComponent(ask.task.id)}`} className="flex min-h-[30px] w-fit max-w-full items-center gap-1.5 text-[14.5px] text-mute no-underline hover:text-ink phone:text-[16px]"><I icon={KanbanIcon} size={15} className="shrink-0" /><span className="truncate">{ask.task.title}</span></a>}
          <HoldAnswer value={onAnswer}><Body agent={agent} ask={ask} kinds={kinds} /></HoldAnswer>
          <ErrorNote message={error} className="mt-2" />
        </div>}</div>
      </div>
    </div>
  </article>
}

function UndoBar({ held, agent, onUndo }: { held: Held; agent: Agent | undefined; onUndo: () => void }) {
  return <div className="pointer-events-auto relative flex min-h-11 max-w-[460px] animate-[undo-in_.2s_cubic-bezier(.2,.85,.25,1)] items-center gap-3 overflow-hidden rounded-[22px] bg-ink py-2 pr-2 pl-3 text-[14.5px]/[1.35] text-card phone:text-[16px]">
    {agent && <Face agent={agent} size={28} className="-my-1" />}
    <span className="line-clamp-3 min-w-0 text-pretty [overflow-wrap:anywhere]">{held.said}</span>
    <Button type="button" variant="bare" onClick={onUndo} className="h-8 shrink-0 rounded-full px-2.5 font-semibold outline-offset-[-2px] outline-card">Undo</Button>
    <i aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 pointer-coarse:hidden origin-left animate-[undo-left_5s_linear_forwards] bg-current opacity-45" />
  </div>
}
