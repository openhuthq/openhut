import { useEffect, useRef, useState, type ComponentType } from 'react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { askTitle } from '@openhut/common/asks/words.ts'
import { ArrowUpRight01Icon } from '@hugeicons/core-free-icons'
import { Face } from '@/components/bot-face'
import { I } from '@/components/ui/icon'
import { botPath, threadRoute } from '@/config/paths'
import { CalmEmpty } from '@/components/calm-empty'
import { ErrorNote, LoadError } from '@/components/error-note'
import { Button, Press } from '@/components/ui/button'
import { ScreenHeader } from '@/components/ui/page-header'
import { ChatAskIcon } from '@/components/request-card'
import { tellPublished } from '@/components/team-app-card'
import { LaterAsk } from '@/features/inbox/ask-card'
import { keepOrder, onReturn, openAfter, saidOf, tooLate } from '@/features/inbox/model'
import type { AskKinds } from '@/lib/asks'
import { ago } from '@/lib/format'
import { RequestError } from '@/lib/api-client'
import { hold, useHold, type Held } from '@/lib/hold'
import { PHONE, useMedia } from '@/lib/media'
import { PhoneHeader } from '@/components/push-list'
import { usePhoneBack } from '@/lib/layout'
import { useScrollMemory } from '@/lib/scroll-memory'
import { useBots } from '@/db/bots'
import { asks, briefings, HoldAnswer, inboxAsks, sendAnswer, useInboxAsks, type Answer } from '@/db/asks'
import { navigate } from '@/lib/router'
import { notice } from '@/lib/toast'
import { cn } from '@/lib/utils'

type Body = ComponentType<{ bot: Bot; ask: Ask; kinds: AskKinds }>
const FOLD = 'grid transition-[grid-template-rows,margin] duration-200 ease-[cubic-bezier(.2,.85,.25,1)]'
const left: { seen: Ask[]; open?: string | null } = { seen: [] }

export function Inbox({ kinds, Body }: { kinds: AskKinds; Body: Body }) {
  const inbox = useInboxAsks()
  const briefing = briefings.use('all', { refetchInterval: 60_000 })
  const roster = useBots()
  const bots = roster.data ?? []
  const phone = useMedia(PHONE)
  const back = usePhoneBack()
  const { held, away, errors } = useHold()
  const page = useRef<HTMLElement>(null)
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  useScrollMemory({ key: 'inbox', element: scroller })
  const [seen, setSeen] = useState(() => onReturn({ seen: left.seen, asks: inbox.data ?? [] }))
  const [picked, setPicked] = useState<string | null | undefined>(left.open ?? undefined)

  const rows = keepOrder({ seen, asks: inbox.data ?? [] })
  if (rows !== seen) setSeen(rows)
  const live = new Set((inbox.data ?? []).filter((ask) => !away.includes(ask.id)).map((ask) => ask.id))
  const open = openAfter({ order: rows.map((ask) => ask.id), live, open: picked })
  if (open !== picked) setPicked(open)
  useEffect(() => { Object.assign(left, { seen: rows, open }) }, [rows, open])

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
  const later = inbox.later.length
  const focusOpen = () => (page.current?.querySelector<HTMLElement>('[data-inbox-body]:not([inert] *)') ?? page.current)?.focus({ preventScroll: true })
  useEffect(() => {
    const focused = document.activeElement
    if ((!heldId && !later) || (focused !== document.body && !focused?.closest('[inert]'))) return
    focusOpen()
  }, [heldId, later])

  const send = async ({ ask, answer }: Held) => {
    try {
      const late = tooLate({ answer, answered: await sendAnswer({ botId: ask.agentId, answer }) })
      if (late) notice({ ...late, failure: true, action: { label: 'Open chat', onClick: () => navigate(botPath({ botId: ask.agentId })) } })
      else if (ask.kind === 'publish_app' && answer.verb === 'approvals' && page.current) void tellPublished({ id: String(ask.input.appId), chat: botPath({ botId: ask.agentId }) })
    } catch (error) {
      const note = error instanceof RequestError ? error.message : 'Couldn’t confirm your answer. Check the question and try again.'
      await asks.again()
      const listed = inboxAsks()?.some((each) => each.id === ask.id)
      if (page.current && listed && !document.activeElement?.matches('input, textarea')) {
        setPicked(ask.id)
        requestAnimationFrame(focusOpen)
      } else notice({ failure: true, title: 'Your answer didn’t go through', note, action: { label: 'Inbox', onClick: () => navigate('/inbox') } })
      throw new Error(note)
    }
  }
  const undo = () => {
    setPicked(heldId)
    hold.undo()
    requestAnimationFrame(focusOpen)
  }
  const explain = () => {
    undo()
    requestAnimationFrame(() => page.current?.querySelector<HTMLElement>('[data-inbox-body]:not([inert] *) [data-write]')?.click())
  }

  return <section ref={page} tabIndex={-1} aria-label="Inbox" className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-canvas outline-none">
    {phone && <PhoneHeader back label="Inbox" title={<>Inbox{live.size > 0 && <span className="text-sm font-normal text-mute tabular-nums">{live.size}</span>}</>} onClose={back} />}
    <div role="status" className="pointer-events-none absolute inset-x-3 bottom-[calc(var(--safe-bottom,0px)+22px)] z-10 flex justify-center phone:bottom-4">
      {held && <UndoBar key={held.ask.id} held={held} bot={bots.find((bot) => bot.id === held.ask.agentId)} onUndo={undo} onExplain={explain} />}
    </div>
    <div ref={setScroller} className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain" onClickCapture={(event) => { if (!hold.settling()) return; event.preventDefault(); event.stopPropagation() }}>
      <LoadError of={[inbox, roster].filter((query) => !query.data)} />
      {!phone && <ScreenHeader title="Inbox" count={live.size} />}
      <div className={cn('mx-auto w-full max-w-[784px] px-4', (live.size > 0 || inbox.later.length > 0 || briefing.data?.length) && 'pb-[120px]')}>
        {(inbox.isPending || (live.size > 0 && roster.isPending)) && <div role="status" aria-label="Loading inbox">
          {[0, 1, 2].map((row) => <div key={row} className="flex min-h-14 items-center gap-3.5 px-4 phone:px-3.5">
            <span className="-mx-1 size-8 rounded-full bg-soft" /><span className="h-3 w-2/3 rounded-md bg-soft" />
          </div>)}
        </div>}
        {rows.map((ask) => {
          const bot = bots.find((each) => each.id === ask.agentId)
          if (!bot) return !roster.isPending && live.has(ask.id) && <p key={ask.id} className="m-0 px-4 py-3 text-sm text-mute">Bot unavailable</p>
          return <Line key={ask.id} bot={bot} ask={ask} kinds={kinds} Body={Body} gone={!live.has(ask.id)} over={!live.has(ask.id) && !away.includes(ask.id)} open={open === ask.id} error={errors[ask.id]} onToggle={() => setPicked(open === ask.id ? null : ask.id)}
            onAnswer={(answer) => { hold.hold({ held: { ask, answer, said: saidOf(answer) }, send }) }} />
        })}
        {inbox.later.length > 0 && <h2 className="mx-4 mt-5 mb-1.5 text-caption font-medium text-mute">Later</h2>}
        {inbox.later.map((ask) => <div key={ask.id} className="px-3"><LaterAsk bot={bots.find((each) => each.id === ask.agentId)} ask={ask} /></div>)}
        {!!briefing.data?.length && <h2 className="mx-4 mt-5 mb-1.5 text-caption font-medium text-mute">Briefing</h2>}
        {briefing.data?.map(item => {
          const bot = bots.find(each => each.id === item.agentId)
          return bot && <a key={item.id} href={threadRoute({ botId: bot.id, threadId: item.threadId })} className="flex min-h-11 items-center gap-2.5 rounded-xl py-1 pr-4 pl-3 text-base text-body no-underline hover:bg-soft">
            <Face bot={bot} size={32} label={bot.name} /><span className="min-w-0 wrap-anywhere">{item.title}</span>
          </a>
        })}
      </div>
      {inbox.data && !live.size && !inbox.later.length && !briefing.data?.length && !briefing.isPending && <CaughtUp bots={bots} />}
    </div>
  </section>
}

function Line({ bot, ask, kinds, Body, gone, over, open, error, onToggle, onAnswer }: {
  bot: Bot; ask: Ask; kinds: AskKinds; Body: Body; gone: boolean; over: boolean; open: boolean; error: string | undefined; onToggle: () => void; onAnswer: (answer: Answer) => void
}) {
  const [opened, setOpened] = useState(open)
  if (open && !opened) setOpened(true)
  const id = `ask-body-${ask.id}`
  return <article inert={gone} aria-label={askTitle(ask)} className={cn(FOLD, 'transition-[grid-template-rows,margin,opacity,scale]', gone ? 'grid-rows-[0fr] scale-[.98] opacity-0 duration-150' : 'grid-rows-[1fr]', open && !gone && 'mt-1.5 mb-2.5')}>
    <div className={cn('min-h-0 overflow-hidden rounded-xl border-[0.5px] border-transparent', gone && 'border-0', open && 'border-hair bg-card')}>
      <div className="flex items-center">
      <Press data-line aria-expanded={open} aria-controls={id} onClick={onToggle}
        className="flex min-h-14 min-w-0 flex-1 select-none items-center gap-2.5 rounded-xl px-3 py-2.5 text-base">
        <Face bot={bot} size={32} />
        <span className="flex min-w-0 flex-1 flex-col [overflow-wrap:anywhere]">
          <span className="text-xs text-mute">{bot.name} · {ago(ask.createdAt)}</span>
          <span className={cn('text-pretty', open ? 'font-medium text-ink' : 'text-body')}>{askTitle(ask)}</span>
        </span>
      </Press>
      {open && ask.threadId && <a href={`${botPath({ botId: ask.agentId })}?ask=${ask.id}`} className="mr-4 inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md text-xs text-mute no-underline hover:text-ink focus-visible:bg-picked phone:mr-1 phone:size-11 phone:justify-center phone:text-action" title="Open chat"><span className="phone:sr-only">Open chat</span><I icon={ArrowUpRight01Icon} size={12} className="phone:size-5" /></a>}
      </div>
      <div id={id} inert={!open} className={cn(FOLD, open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
        <div className="min-h-0 overflow-hidden">{opened && !over && <div data-inbox-body tabIndex={-1} className="flex flex-col outline-none gap-1 px-4 pb-4 phone:px-3.5 phone:pb-3.5">
          <HoldAnswer value={onAnswer}><ChatAskIcon value={kinds.icons[ask.kind]}><Body bot={bot} ask={ask} kinds={kinds} /></ChatAskIcon></HoldAnswer>
          <ErrorNote message={error} className="mt-2 p-0" />
        </div>}</div>
      </div>
    </div>
  </article>
}

function UndoBar({ held, bot, onUndo, onExplain }: { held: Held; bot: Bot | undefined; onUndo: () => void; onExplain: () => void }) {
  const wordless = held.answer.verb === 'declines' && !('note' in held.answer.body && held.answer.body.note) && held.ask.kind !== 'call_tool'
  return <div className="pointer-events-auto relative flex min-h-11 max-w-[460px] animate-undo items-center gap-3 overflow-hidden rounded-xl border-[0.5px] border-hair bg-card py-2 pr-2 pl-3 text-base text-ink shadow-pop">
    {bot && <Face bot={bot} size={28} className="-my-1" />}
    <span className="line-clamp-3 min-w-0 text-pretty [overflow-wrap:anywhere]">{held.said}</span>
    {wordless && <Button variant="quiet" size="sm" onClick={onExplain}>Say why</Button>}
    <Button variant="secondary" size="sm" onClick={onUndo}>Undo</Button>
    <i aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 pointer-coarse:hidden origin-left animate-countdown bg-ink/45" />
  </div>
}

function CaughtUp({ bots }: { bots: Bot[] }) {
  return <CalmEmpty className="mt-[22vh] pb-20 phone:my-auto phone:py-8" title="You’re all caught up" line="When a bot needs an answer, it shows here." faces={bots.slice(0, 3).map((bot) => <Face key={bot.id} bot={bot} size={26} snug />)} />
}
