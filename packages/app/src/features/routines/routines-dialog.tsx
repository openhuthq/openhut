import { PageHeader, DesktopNav } from '@/components/ui/page-header'
import { PhoneNav } from '@/components/phone-nav'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { afterPageChange } from '@/components/push-list'
import { ArrowRight01Icon, CancelCircleIcon, CircleIcon, Loading02Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Routine } from '@openhut/common/routines/routine.ts'
import { Button } from '@/components/ui/button'
import { ListRow } from '@/components/rows'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { useConfirming } from '@/components/confirm-button'
import { EmptyState } from '@/components/empty-state'
import { ErrorNote } from '@/components/error-note'
import { Loading } from '@/components/status'
import { I } from '@/components/ui/icon'
import { DialogCard } from '@/components/window'
import { botPath, threadRoute } from '@/config/paths'
import { Face } from '@/components/bot-face'
import { useRunRoutine, useStopRoutine, useUpdateRoutine, useRoutines } from '@/db/routines'
import { Switch } from '@/components/ui/switch'
import { dateOf, dayOf, nextOf, onceOf, scheduleOf, timeOf } from '@/lib/when'
import { navigate, open as showOverlay, usePath } from '@/lib/router'
import { Feedback } from '@/components/feedback'
import { PHONE, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'

const DAY_MS = 86_400_000

export function RoutinesDialog({ bot, open, onClose }: { bot: Bot; open: string | undefined; onClose: () => void }) {
  const routines = useRoutines(bot.id, bot.canEdit)
  if (useMedia(PHONE)) return <PhoneRoutines bot={bot} selected={open} items={routines.data} onClose={onClose}>
    <ErrorNote className="mx-5 mt-3 w-auto" message={routines.error?.message} />
    {!routines.data && !routines.error && <Loading />}
    {!open && routines.data?.length === 0 && <Empty bot={bot} />}
  </PhoneRoutines>
  return <DialogCard onClose={onClose} className={cn('h-[min(720px,calc(100vh-48px))] w-[min(1080px,calc(100vw-32px))] gap-0 overflow-hidden p-0 phone:flex-col phone:[&>div:has(>nav)]:flex-col phone:[&_nav]:max-h-[30%] phone:[&_nav]:w-full phone:[&_nav]:border-r-0 phone:[&_nav]:border-b phone:[&_section]:min-h-0 phone:[&_section>div:last-child]:flex-wrap', 'flex-col')}>
    <PageHeader as={DialogTitle} trailing={<DesktopNav onClick={onClose} />} title={<><Face bot={bot} size={36} />Routines</>} className="mb-0 min-h-14 border-b border-hair" />
    <ErrorNote className="mx-5 mt-3 w-auto" message={routines.error?.message} />
    {!routines.data && !routines.error && <Loading />}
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
      const row = nav?.querySelector<HTMLElement>(`[data-item="${CSS.escape(saved.id)}"]`)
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
          {items.map((each) => <ListRow size="lg" key={each.id} data-item={each.id}
            className="border-b border-hair"
            onClick={() => { origin.current = { id: each.id, top: list.current?.scrollTop }; show(each.id) }}>
            <span className="grid min-w-0 flex-1 gap-1">
              <span className="text-base font-medium">{each.name}</span>
              <span className="flex items-start gap-1.5 text-caption text-mute"><StatusCircle routine={each} />{each.stopped ? 'Stopped' : lineOf({ routine: each, now })}</span>
            </span>
            <I icon={ArrowRight01Icon} size={16} className="shrink-0 text-mute" />
          </ListRow>)}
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
        className="flex gap-2.5 rounded-lg px-2 py-2 text-ink no-underline hover:bg-hover aria-[current]:bg-picked">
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
  const { confirming, setConfirming, box } = useConfirming()
  const stop = useStopRoutine(bot.id)
  const run = useRunRoutine(bot.id)
  const running = run.isPending || routine.last?.status === 'open'
  const removed = onRemoved ?? (() => navigate(botPath({ botId: bot.id, dialog: 'routines' }), true))
  const action = routine.stopped ? 'Clear' : 'Stop'
  return <section className="flex min-w-0 flex-1 flex-col phone:min-h-0 phone:wrap-anywhere">
    <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-7 pt-4 pb-8 phone:gap-3 phone:p-4 phone:pt-0">
      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="m-0 text-base font-semibold text-balance">{routine.name}</h2>
          {(routine.stopped || routine.last?.status === 'failed' || running) && <span className={cn('hidden text-caption phone:block', routine.last?.status === 'failed' && !routine.stopped && !running ? 'text-fail' : 'text-mute')}>
            {routine.stopped ? 'Stopped' : running ? 'Running now' : 'Last run failed'}
          </span>}
        </div>
        <div className="flex flex-wrap items-center gap-x-4">
          <p className="m-0 flex flex-wrap items-center gap-x-1.5 text-caption text-body">
            <span>{routine.stopped ?? whenOf(routine)}</span>
            {routine.until && !routine.stopped && <><span className="text-mute-2">·</span><span>until {dateOf(new Date(routine.until))}</span></>}
          </p>
          {bot.canEdit && !routine.stopped && routine.cron && <Settings bot={bot} routine={routine} />}
        </div>
      </div>
      <div className="flex gap-3">
        <Face bot={bot} size={28} className="mt-0.5 shrink-0" />
        <p className="m-0 max-w-[60ch] text-sm whitespace-pre-wrap text-ink">{routine.plan}</p>
      </div>
      {routine.last && <div className="ml-10 grid gap-1">
        <span className="text-xs text-mute">Last time · {dayOf({ at: new Date(routine.last.at), now })}, {timeOf(new Date(routine.last.at))}</span>
        <p className="m-0 flex max-w-[60ch] gap-1.5 text-sm whitespace-pre-wrap text-ink">
          {routine.last.status === 'failed' && <I icon={CancelCircleIcon} size={15} className="mt-[3px] shrink-0 text-fail" />}
          {saidOf(routine.last)}
        </p>
        {routine.threadId && <a href={threadRoute({ botId: bot.id, threadId: routine.threadId })} className="inline-flex w-fit items-center gap-1 py-1 text-sm font-medium text-hue-blue phone:min-h-11">
          Open thread <I icon={ArrowRight01Icon} size={15} />
        </a>}
      </div>}
    </div>
    <Feedback error={stop.error} message={`Couldn’t ${action.toLowerCase()} this routine. Check its schedule and try again.`} />
    <Feedback error={run.error} message="Couldn’t confirm the run. Check the last run before trying again." />
    <div ref={box} className="flex items-center gap-2 border-t border-hair px-5 py-3 phone:shrink-0 phone:flex-wrap phone:px-4">
      {confirming
        ? <><span className="text-caption">{routine.stopped ? 'Takes it off the list.' : `${bot.name} won’t run it again.`}</span>
          <span className="ml-auto flex gap-2"><Button variant="secondary" autoFocus onClick={() => setConfirming(false)}>Cancel</Button>
            <Button variant="destructive" disabled={stop.isPending || !bot.canEdit} onClick={() => stop.mutate(routine.id, { onSuccess: removed })}>{action}</Button></span></>
        : <>
          <span className="text-caption text-body">{routine.stopped ? 'Want it running again?' : 'Want it different?'} <Button variant="link" onClick={() => navigate(botPath({ botId: bot.id }))}>Tell {bot.name}</Button>.</span>
          {bot.canEdit && <span className="ml-auto flex gap-2">
            {!routine.stopped && <Button variant="secondary" disabled={running} aria-live="polite" onClick={() => run.mutate(routine.id)}>{running ? 'Running…' : 'Run now'}</Button>}
            <Button variant="destructive" onClick={() => setConfirming(true)}>{action}</Button>
          </span>}
        </>}
    </div>
  </section>
}

function StatusCircle({ routine }: { routine: Routine }) {
  if (routine.last?.status === 'open') return <I icon={Loading02Icon} size={15} className="mt-0.5 text-wait" />
  if (routine.stopped || routine.last?.status === 'failed') return <I icon={CancelCircleIcon} size={15} className="mt-0.5 text-fail" />
  return <I icon={CircleIcon} size={15} className="mt-0.5 text-mute-2" />
}

function lineOf({ routine, now }: { routine: Routine; now: Date }): string {
  if (routine.stopped) return routine.stopped
  if (routine.last?.status === 'open') return 'Running now'
  if (routine.last?.status === 'failed') return 'Last run failed'
  return routine.nextRunAt ? nextOf({ at: new Date(routine.nextRunAt), now }) : 'Running now'
}

function whenOf(routine: Routine): string {
  if (routine.cron) return scheduleOf(routine.cron)
  return routine.at ? onceOf(new Date(routine.at)) : ''
}

function saidOf(last: NonNullable<Routine['last']>): string {
  if (last.status === 'quiet') return 'Nothing new.'
  if (last.status === 'open') return 'Running now…'
  return last.text ?? ''
}

function Empty({ bot }: { bot: Bot }) {
  return <EmptyState className="flex-1 justify-center" line="No routines yet" />
}

function Settings({ bot, routine }: { bot: Bot; routine: Routine }) {
  const update = useUpdateRoutine(bot.id)
  return <label className="flex min-h-8 items-center gap-3 text-caption phone:min-h-11"><span className="shrink-0 text-mute">No end date</span>
    <Switch checked={routine.until === null} aria-label="No end date" disabled={update.isPending}
      onCheckedChange={(on) => update.mutate({ id: routine.id, until: on ? null : new Date(Date.now() + 90 * DAY_MS).toISOString() })} />
    <Feedback error={update.error} message="Couldn’t change the end date. Check the schedule and try again." />
  </label>
}
