import { useQueryClient } from '@tanstack/react-query'
import { PhoneNav } from '@/components/phone-nav'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ComputerIcon, ComputerRemoveIcon, Cursor01Icon, FullScreenIcon, MinimizeScreenIcon, PictureInPictureIcon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/error-note'
import { I } from '@/components/ui/icon'
import { LoadingState } from '@/components/loading-state'
import { Screen } from '@/features/computer/screen'
import { screenStateOf, useLive, type ScreenState } from '@/features/computer/live'
import { PHONE, TOUCH, useMedia } from '@/lib/media'
import { useCredits } from '@/lib/cloud'
import { useIsAdmin } from '@/db/people'
import { CREDITS_KEY } from '@/lib/query-keys'
import { withBase } from '@/lib/base'
import { cn } from '@/lib/utils'

const HOLD_IDLE_S = 120
const FAIL_MS = 30_000
const SLOW_MS = 5_000

export const ACTION_WORDS: Record<string, string> = { open: 'Opened', navigate: 'Opened', click: 'Clicked', fill: 'Filled in', type: 'Typed', press: 'Pressed a key', scroll: 'Scrolled', snapshot: 'Read the page', get: 'Read the page', screenshot: 'Took a screenshot', back: 'Went back', forward: 'Went forward', reload: 'Reloaded' }

type ComputerProps = { bot: Bot; control: boolean; sheet?: boolean; onFloat?: () => void; onBrowsing: (browsing: boolean) => void; children: (parts: { screen: ReactNode; headerActions: ReactNode; status?: ReactNode; full: boolean }) => ReactNode }

export function ComputerView(props: ComputerProps) {
  const credits = useCredits().data
  const admin = useIsAdmin()
  const none = credits?.granted === 0
  if (!props.bot.computer && credits?.left === 0) return props.children({ headerActions: null, full: false, screen: <section role="alert" className="m-auto flex w-full max-w-md flex-col items-center gap-3 overflow-auto rounded-xl bg-card p-5 text-ink">
    <I icon={ComputerRemoveIcon} size={32} className="text-mute" />
    <strong className="text-base font-medium text-ink">{none ? 'No computer yet' : 'Out of credits'}</strong>
    {none && !admin
      ? <span className="text-sm text-mute">Ask an admin to connect a computer.</span>
      : <a href={withBase(none ? '/settings/computers' : '/settings/billing')} className="text-sm font-medium text-ink underline underline-offset-2">{none ? 'Connect a computer' : 'View billing'}</a>}
  </section> })
  return <ConnectedComputer {...props} />
}

function ConnectedComputer({ bot, control, sheet, onFloat, onBrowsing, children }: ComputerProps) {
  const client = useQueryClient()
  const live = useLive(bot.id, { open: true, onCreditsOut: () => void client.invalidateQueries({ queryKey: CREDITS_KEY }) })
  const up = !!live.liveUrl
  const [since, setSince] = useState(() => Date.now())
  const [slow, setSlow] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (up) {
      setSlow(false)
      setFailed(false)
      return
    }
    if (live.fatal) return
    const s = setTimeout(() => setSlow(true), Math.max(0, since + SLOW_MS - Date.now()))
    const f = setTimeout(() => setFailed(true), Math.max(0, since + FAIL_MS - Date.now()))
    return () => { clearTimeout(s); clearTimeout(f) }
  }, [up, live.fatal, since])
  const screenState = screenStateOf({ up, failed, fatal: live.fatal, asleep: false, slow })
  const phone = useMedia(PHONE)
  const touch = useMedia(TOUCH)
  const [lastInput, setLastInput] = useState(() => Date.now())
  const [now, setNow] = useState(Date.now())
  const mine = live.mine
  const [full, setFull] = useFull(sheet)
  const fullButton = useRef<HTMLButtonElement>(null)
  const exitButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!full || touch) return
    exitButton.current?.focus({ preventScroll: true })
    return () => fullButton.current?.focus({ preventScroll: true })
  }, [full, touch])
  const name = bot.name
  useEffect(() => onBrowsing(live.busy), [live.busy, onBrowsing])
  useEffect(() => () => onBrowsing(false), [onBrowsing])
  useLayoutEffect(() => {
    if (!mine) return
    const start = Date.now()
    setLastInput(start)
    setNow(start)
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(tick)
  }, [mine])
  const input = () => {
    if (live.input()) setLastInput(Date.now())
  }
  // Touch events inside a provider iframe do not bubble up to the page.
  const touched = useEffectEvent(input)
  useEffect(() => {
    if (!mine || !sheet) return
    window.addEventListener('openhut-browser-touch', touched)
    return () => window.removeEventListener('openhut-browser-touch', touched)
  }, [mine, sheet])
  const retry = () => {
    setSince(Date.now())
    setSlow(false)
    setFailed(false)
    live.retry()
  }
  const left = Math.max(0, HOLD_IDLE_S - Math.floor(Math.max(0, now - lastInput) / 1000))
  const host = addressOf(live.url).host.replace(/^www\./, '')
  const last = live.actions[0]
  const doing = last ? ACTION_WORDS[last.action] ?? last.action : host
  const compact = useMedia('(max-width: 560px)')
  const inTitle = phone && sheet && mine && compact && !full
  const timer = <span className="tabular-nums opacity-80">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>
  const hint = `${name} waits while you use the browser, and carries on after 2 minutes without input.`
  const badge = <span title={hint} className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11.5px] font-medium whitespace-nowrap', full ? 'bg-white/15 text-white' : 'bg-ink text-card')}>{compact ? 'In control' : 'You’re in control'} {timer}</span>
  const status = inTitle ? <span title={hint} className="inline-flex items-center gap-1.5 text-[13px] leading-5 whitespace-nowrap"><span className="max-[310px]:sr-only">In control</span>{timer}</span> : null
  const holding = mine
    ? <span className={cn('flex items-center gap-1.5 phone:contents', full && !phone && 'landscape:flex-col')}>
      {!inTitle && badge}
      <Button size="sm" variant="secondary" className="max-[360px]:px-2" onClick={() => live.hold(false)}>Hand back</Button>
    </span>
    : live.held ? <span className="text-[11.5px] whitespace-nowrap text-mute">In use in another window</span>
      : control && <Button size="sm" variant="secondary" disabled={!up} title={`${name} waits while you use the browser, to sign in or get past a check, and carries on when you hand back.`} onClick={() => live.hold(true)}>Take over</Button>
  const floatBtn = !phone && up && onFloat && <Button variant="ghost" size="icon-sm" aria-label="Float over chat" title="Float over chat" onClick={onFloat}><I icon={PictureInPictureIcon} size={15} /></Button>
  const enter = sheet && up && <Button ref={fullButton} variant="ghost" size="icon-sm" aria-label="Full screen" title="Full screen" onClick={() => setFull(true)}><I icon={FullScreenIcon} size={16} /></Button>
  const headerActions = (holding || floatBtn || enter) && <span className="flex shrink-0 items-center gap-1">{holding}{floatBtn}{enter}</span>
  const view = <section data-theme={full ? 'dark' : undefined} aria-label={`${name}’s browser`} className={cn('flex min-h-0 flex-1 gap-2', full ? 'relative size-full flex-col items-center justify-center bg-black p-2 phone:gap-1 [container-type:size]' : 'flex-col', full && !compact && 'landscape:flex-row')}>
    {live.error && <ErrorNote message={live.error} />}
    <div className={cn('relative min-h-0 w-full flex-1 overflow-hidden bg-[#0b0d10]', full ? 'size-full' : 'rounded-xl border border-hair')}>
      <Screen url={live.liveUrl} control={mine} label={`${name}’s screen`} onInput={input} />
      {!up && <ScreenWaiting state={screenState} reason={live.fatal?.reason} onRetry={retry} />}
    </div>
    {live.busy && !mine && !full && <div className="flex shrink-0 min-w-0 items-center gap-2 px-1 text-xs text-body"><I icon={Cursor01Icon} size={13} className="text-mute" /><span className="truncate">{doing}</span></div>}
    {full && <div data-computer-controls className={cn('flex shrink-0 items-center gap-2 phone:flex-wrap phone:justify-center phone:gap-1', !compact && 'landscape:flex-col')}>
      <PhoneNav back label="Exit full screen" className="hidden phone:grid phone:ml-1" onClick={() => setFull(false)} />
      {holding}
      <Button ref={exitButton} variant="ghost" size="icon-sm" className="phone:hidden" aria-label="Exit full screen" title="Exit full screen" onClick={() => setFull(false)}><I icon={MinimizeScreenIcon} size={16} /></Button>
    </div>}
  </section>
  return children({ screen: view, headerActions, status, full })
}

function useFull(sheet?: boolean) {
  const [full, setFull] = useState(false)
  const on = full && !!sheet
  useEffect(() => {
    if (!on) return
    const page = document.documentElement
    page.requestFullscreen?.().then(() => (screen.orientation as ScreenOrientation & { lock?: (to: string) => Promise<void> }).lock?.('landscape')).catch(() => undefined)
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.repeat) return
      event.preventDefault()
      event.stopImmediatePropagation()
      setFull(false)
    }
    window.addEventListener('keydown', escape, true)
    const left = () => { if (!document.fullscreenElement) setFull(false) }
    document.addEventListener('fullscreenchange', left)
    return () => {
      window.removeEventListener('keydown', escape, true)
      document.removeEventListener('fullscreenchange', left)
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    }
  }, [on])
  return [on, setFull] as const
}

function ScreenWaiting({ state, reason, onRetry }: { state: ScreenState; reason?: string; onRetry: () => void }) {
  if (state === 'fail') return <LoadingState screen failed icon={ComputerRemoveIcon} line="Couldn’t load the browser" sub={reason || 'The browser didn’t answer. Try again in a moment.'} onRetry={onRetry} />
  return <LoadingState screen icon={ComputerIcon} line="Starting the browser…" />
}

export function addressOf(url: string) {
  try {
    const parsed = new URL(url)
    return { host: parsed.host }
  } catch {
    return { host: url }
  }
}
