import { PageHeader, DesktopNav } from '@/components/ui/page-header'
import { PhoneNav } from '@/components/phone-nav'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { afterPageChange } from '@/components/push-list'
import { CancelCircleIcon, CircleIcon, HelpCircleIcon, Loading02Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Routine } from '@openhut/common/routines/routine.ts'
import { clockOf, scheduleOf } from '@openhut/common/routines/schedule.ts'
import { Button } from '@/components/ui/button'
import { SettingsSkeleton } from '@/components/rows'
import { Md } from '@/components/markdown'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { ConfirmButton } from '@/components/confirm-button'
import { RoutineRows } from '@/components/bot-rows'
import { AskBot } from '@/components/ask-bot'
import { EmptyState } from '@/components/empty-state'
import { LoadError } from '@/components/error-note'
import { I } from '@/components/ui/icon'
import { DialogCard } from '@/components/window'
import { botPath } from '@/config/paths'
import { Face } from '@/components/bot-face'
import { useRunRoutine, useStopRoutine, useUpdateRoutine, useRoutines } from '@/db/routines'
import { Switch } from '@/components/ui/switch'
import { comingUp, dateOf, dayOf, onceOf } from '@/lib/when'
import { navigate, open as showOverlay, usePath } from '@/lib/router'
import { Feedback } from '@/components/feedback'
import { PHONE, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'

const DAY_MS = 86_400_000

export function RoutinesDialog({ bot, open, onClose }: { bot: Bot; open: string | undefined; onClose: () => void }) {
  const routines = useRoutines(bot.id, bot.canEdit)
  if (useMedia(PHONE)) return <PhoneRoutines bot={bot} selected={open} items={routines.data} onClose={onClose}>
    <LoadError of={routines} />
    {!routines.data && !routines.error && <div className="px-4"><SettingsSkeleton plain count={4} /></div>}
    {!open && routines.data?.length === 0 && <div className="p-4"><Empty bot={bot} /></div>}
  </PhoneRoutines>
  return <DialogCard onClose={onClose} className={cn('h-[min(720px,calc(100vh-48px))] w-[min(1080px,calc(100vw-32px))] gap-0 overflow-hidden p-0 phone:flex-col phone:[&>div:has(>nav)]:flex-col phone:[&_nav]:max-h-[30%] phone:[&_nav]:w-full phone:[&_nav]:border-r-0 phone:[&_nav]:border-b phone:[&_section]:min-h-0 phone:[&_section>div:last-child]:flex-wrap', 'flex-col')}>
    <PageHeader as={DialogTitle} trailing={<DesktopNav onClick={onClose} />} title={<><Face bot={bot} size={36} />Routines</>} className="mb-0 min-h-14 border-b border-hair" />
    <LoadError of={routines} />
    {!routines.data && !routines.error && <div className="p-4"><SettingsSkeleton plain count={4} /></div>}
    {routines.data && (routines.data.length ? <Split bot={bot} routines={routines.data} open={open} /> : <Empty bot={bot} />)}
  </DialogCard>
}

function PhoneRoutines({ bot, selected, items, onClose, children }: {
  bot: Bot
  selected?: string
  items?: Routine[]
  onClose: () => void
  children?: ReactNode
}) {
  const now = new Date()
  const botId = bot.id
  const path = usePath()
  const standalone = path === botPath({ botId, dialog: 'routines', detail: selected })
  const setup = path === botPath({ botId, dialog: 'setup', detail: 'routines' })
  const item = items?.find((each) => each.id === selected)
  const list = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const origin = useRef<{ id: string; top?: number } | null>(null)

  // Replace only the current level so Close still has the original caller.
  function show(next?: string) {
    if (standalone) navigate(botPath({ botId, dialog: 'routines', detail: next }), true)
    else showOverlay(next ? `routines:${next}` : 'routines')
  }

  const back = setup ? onClose : () => show()

  useLayoutEffect(() => {
    if (selected) {
      origin.current = { id: selected, top: origin.current?.top }
      heading.current?.focus({ preventScroll: true })
      return
    }
    const saved = origin.current
    if (!saved) return
    return afterPageChange(() => {
      const nav = list.current
      const row = nav?.querySelector<HTMLElement>(`[data-item="routines:${CSS.escape(saved.id)}"] button`)
      if (nav && saved.top !== undefined) nav.scrollTop = saved.top
      row?.focus({ preventScroll: true })
      row?.scrollIntoView({ block: 'nearest' })
      origin.current = null
    })
  }, [selected])

  return <Dialog size="full" onClose={onClose} className="flex-col wrap-anywhere">
    <div key={selected} className="flex min-h-0 flex-1 flex-col">
      <PageHeader as={DialogTitle} headingRef={heading} title="Routines"
        leading={<PhoneNav back={!!selected} onClick={selected ? back : onClose} />} />
      {children}
      {selected ? item ? <Detail key={item.id} bot={bot} routine={item} now={now} onRemoved={back} /> : items && <p className="p-4">This routine is no longer available.</p> : <>
        {items && items.length > 0 && <nav ref={list} aria-label="Routines" className="min-h-0 flex-1 overflow-y-auto px-4">
          <RoutineRows routines={items} onOpen={(id) => { origin.current = { id, top: list.current?.scrollTop }; show(id) }} />
        </nav>}
      </>}
    </div>
  </Dialog>
}

function Split({ bot, routines, open }: { bot: Bot; routines: Routine[]; open: string | undefined }) {
  const path = usePath()
  const standalone = path === botPath({ botId: bot.id, dialog: 'routines', detail: open })
  const href = (id: string) => standalone
    ? botPath({ botId: bot.id, dialog: 'routines', detail: id })
    : `${path}?open=${encodeURIComponent(`routines:${id}`)}`
  const picked = routines.find((each) => each.id === open) ?? routines[0]
  const now = new Date()
  return <div className="flex min-h-0 flex-1">
    <nav aria-label="Routines" className="flex w-[340px] shrink-0 flex-col gap-0.5 overflow-auto border-r border-hair bg-sidebar p-4">
      {routines.map((each) => <a key={each.id} href={href(each.id)} aria-current={each.id === picked.id || undefined}
        className="flex gap-2.5 rounded-lg px-2 py-2 text-ink no-underline hover:bg-hover aria-[current]:bg-picked aria-[current]:[--mute:var(--body)]">
        <StatusCircle routine={each} />
        <span className="grid min-w-0 gap-0.5">
          <span className="truncate text-caption">{each.name}</span>
          <span className="truncate text-xs text-mute">{lineOf({ routine: each, now })}</span>
        </span>
      </a>)}
    </nav>
    <Detail key={picked.id} bot={bot} routine={picked} now={now} onRemoved={standalone ? undefined : () => showOverlay('routines')} />
  </div>
}

function Detail({ bot, routine, now, onRemoved }: { bot: Bot; routine: Routine; now: Date; onRemoved?: () => void }) {
  const stop = useStopRoutine(bot.id)
  const run = useRunRoutine(bot.id)
  const waiting = !!routine.last?.waiting
  const running = run.isPending || (routine.last?.status === 'open' && !waiting)
  const removed = onRemoved ?? (() => navigate(botPath({ botId: bot.id, dialog: 'routines' }), true))
  const editable = bot.canEdit && !routine.stopped && !!routine.cron
  const ends = routine.until && !routine.stopped ? `until ${dateOf(new Date(routine.until))}` : ''
  return <section className="flex min-w-0 flex-1 flex-col phone:min-h-0 phone:wrap-anywhere">
    <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-7 pt-4 pb-8 phone:gap-3 phone:p-4 phone:pt-0">
      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="m-0 text-base font-semibold text-balance">{routine.name}</h2>
          {(routine.stopped || routine.last?.status === 'failed' || running || waiting) && <span className="hidden text-caption text-mute phone:block">
            {run.isPending ? 'Running now' : routine.stopped ? 'Stopped' : lineOf({ routine, now })}
          </span>}
        </div>
        <div className="flex flex-col">
          <p className="m-0 text-caption text-body">{[routine.stopped ?? whenOf(routine), !routine.stopped && !running && routine.nextRunAt && routine.cron && comingUp({ routine, now }).split(' · ')[1], !editable && ends].filter(Boolean).join(' · ')}</p>
          {editable && <EndDate bot={bot} routine={routine} ends={ends} />}
        </div>
      </div>
      <div className="flex gap-3">
        <Face bot={bot} size={28} className="mt-0.5 shrink-0" />
        <p className="m-0 max-w-[60ch] text-sm whitespace-pre-wrap text-ink">{routine.plan}</p>
      </div>
      {routine.last && <div className="ml-10 grid gap-1">
        <span className="text-xs text-mute">Last time · {dayOf({ at: new Date(routine.last.at), now })}, {clockOf(new Date(routine.last.at))}</span>
        <div className="flex max-w-[60ch] gap-1.5">
          {routine.last.status === 'failed' && <I icon={CancelCircleIcon} size={15} className="mt-[3px] shrink-0 text-fail" />}
          <Md text={saidOf(routine.last)} compact className="min-w-0 text-sm wrap-anywhere" />
        </div>
      </div>}
    </div>
    <Feedback error={run.error} message="Couldn’t confirm the run. Check the last run before trying again." />
    <div className="flex items-center gap-2 border-t border-hair px-5 py-3 phone:shrink-0 phone:flex-wrap phone:px-4">
      <span className="text-caption text-body">{routine.stopped ? 'Want it running again?' : 'Want it different?'} <AskBot variant="link" bot={bot} label={`Tell ${bot.name}`} text={routine.stopped ? `Start the “${routine.name}” routine again` : `Change the “${routine.name}” routine: `} />.</span>
      {bot.canEdit && <span className="ml-auto flex gap-2">
        {!routine.stopped && <Button variant="secondary" disabled={running || waiting} aria-live="polite" onClick={() => run.mutate(routine.id)}>{running ? 'Running…' : 'Run now'}</Button>}
        <ConfirmButton variant="destructive" question={`Delete ${routine.name}?`} detail={routine.stopped ? 'Takes it off the list.' : `${bot.name} won’t run it again.`} action="Delete" onConfirm={() => { stop.mutate(routine.id); removed() }}>Delete</ConfirmButton>
      </span>}
    </div>
  </section>
}

function StatusCircle({ routine }: { routine: Routine }) {
  if (routine.last?.waiting) return <I icon={HelpCircleIcon} size={15} className="mt-0.5 text-wait" />
  if (routine.last?.status === 'open') return <I icon={Loading02Icon} size={15} className="mt-0.5 text-wait" />
  if (routine.stopped || routine.last?.status === 'failed') return <I icon={CancelCircleIcon} size={15} className="mt-0.5 text-fail" />
  return <I icon={CircleIcon} size={15} className="mt-0.5 text-mute-2" />
}

function lineOf({ routine, now }: { routine: Routine; now: Date }): string {
  if (routine.stopped) return routine.stopped
  if (routine.last?.status === 'open') return routine.last.waiting ? 'Waiting for you' : 'Running now'
  if (routine.last?.status === 'failed') return 'Last run failed'
  return comingUp({ routine, now })
}

function whenOf(routine: Routine): string {
  if (routine.cron) return scheduleOf({ cron: routine.cron, zone: routine.zone })
  return routine.at ? onceOf(new Date(routine.at)) : ''
}

function saidOf(last: NonNullable<Routine['last']>): string {
  if (last.status === 'quiet') return 'Nothing new.'
  if (last.status === 'open') return [last.text, last.waiting ? '**[Waiting for your answer](/inbox)**' : 'Running now…'].filter(Boolean).join('\n\n')
  return last.text ?? ''
}

function Empty({ bot }: { bot: Bot }) {
  return <EmptyState art="routines" title="No routines yet" line={`Ask ${bot.name} to do something on a schedule, like every Monday morning.`} action={<AskBot bot={bot} text="Every Monday at 9am, " />} />
}

function EndDate({ bot, routine, ends }: { bot: Bot; routine: Routine; ends: string }) {
  const update = useUpdateRoutine(bot.id)
  return <>
    <label className="flex min-h-8 items-center gap-3 self-start text-caption phone:min-h-11"><span className="shrink-0 text-mute">No end date</span>
      <Switch checked={routine.until === null} aria-label="No end date"
        onCheckedChange={(on) => update.mutate({ id: routine.id, until: on ? null : new Date(Date.now() + 90 * DAY_MS).toISOString() })} />
      <span className="text-body">{ends}</span>
    </label>
    <Feedback error={update.error} message="Couldn’t change the end date. Check the schedule and try again." />
  </>
}
