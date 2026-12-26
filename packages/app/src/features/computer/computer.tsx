import { useQueryClient } from '@tanstack/react-query'
import { PhoneNav } from '@/components/phone-nav'
import { useEffect, useRef, useState, type ReactNode } from 'react'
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
import { CREDITS_KEY } from '@/lib/query-keys'
import { withBase } from '@/lib/base'
import { cn } from '@/lib/utils'

const HOLD_IDLE_S = 120
const FAIL_MS = 30_000
const SLOW_MS = 5_000

export const ACTION_WORDS: Record<string, string> = { open: 'Opened', navigate: 'Opened', click: 'Clicked', fill: 'Filled in', type: 'Typed', press: 'Pressed a key', scroll: 'Scrolled', snapshot: 'Read the page', get: 'Read the page', screenshot: 'Took a screenshot', back: 'Went back', forward: 'Went forward', reload: 'Reloaded' }

type ComputerProps = { bot: Bot; control: boolean; sheet?: boolean; onFloat?: () => void; onState: (state: ScreenState) => void; onBrowsing: (browsing: boolean) => void; children: (parts: { screen: ReactNode; headerActions: ReactNode; actions: ReactNode; full: boolean }) => ReactNode }

export function ComputerView(props: ComputerProps) {
  const out = useCredits().data?.left === 0
  const { onState, children } = props
  useEffect(() => { if (out) onState('fail') }, [out, onState])
  if (out) return children({ headerActions: null, actions: null, full: false, screen: <section role="alert" className="m-auto flex w-full max-w-md flex-col items-center gap-3 overflow-auto rounded-xl bg-card p-5 text-ink">
    <I icon={ComputerRemoveIcon} size={32} className="text-mute" />
    <strong className="text-base font-medium text-ink">Out of credits</strong>
    <a href={withBase('/settings/billing')} className="text-sm font-medium text-ink underline underline-offset-2">View billing</a>
  </section> })
  return <ConnectedComputer {...props} />
}

function ConnectedComputer({ bot, control, sheet, onFloat, onState, onBrowsing, children }: ComputerProps) {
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
  const [lastInput, setLastInput] = useState(0)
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
  useEffect(() => onState(screenState), [screenState, onState])
  useEffect(() => () => onState('load'), [onState])
  useEffect(() => {
    if (!mine) return
    setLastInput(Date.now())
    setNow(Date.now())
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(tick)
  }, [mine])
  const input = () => {
    setLastInput(Date.now())
    live.input()
  }
  const retry = () => {
    setSince(Date.now())
    setSlow(false)
    setFailed(false)
    live.retry()
  }
  const left = Math.max(0, HOLD_IDLE_S - Math.round((now - lastInput) / 1000))
  const host = addressOf(live.url).host.replace(/^www\./, '')
  const last = live.actions[0]
  const doing = last ? ACTION_WORDS[last.action] ?? last.action : host
  const holding = mine
    ? <span className={cn('flex items-center gap-1.5 phone:contents', full && 'landscape:flex-col landscape:phone:flex')}>
      <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11.5px] font-medium whitespace-nowrap', full ? 'bg-white text-black' : 'bg-ink text-card')} title={`${name} waits while you use the browser, and carries on after 2 minutes without input.`}>You’re in control <span className="tabular-nums opacity-70">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span></span>
      <Button size="sm" variant="secondary" onClick={() => live.hold(false)}>Hand back</Button>
    </span>
    : live.held ? <span className="text-[11.5px] whitespace-nowrap text-mute">In use in another window</span>
      : control && <Button size="sm" variant="secondary" disabled={!up} title={`${name} waits while you use the browser, to sign in or get past a check, and carries on when you hand back.`} onClick={() => live.hold(true)}>Take over</Button>
  const floatBtn = !phone && up && onFloat && <Button variant="ghost" size="icon-sm" aria-label="Float over chat" title="Float over chat" onClick={onFloat}><I icon={PictureInPictureIcon} size={15} /></Button>
  const enter = sheet && up && <Button ref={fullButton} variant="ghost" size="icon-sm" aria-label="Full screen" title="Full screen" onClick={() => setFull(true)}><I icon={FullScreenIcon} size={16} /></Button>
  const narrow = useMedia('(max-width: 560px)')
  const stackHolding = phone && !!sheet && mine && narrow
  const headerActions = (holding || floatBtn || enter) && <span className="flex shrink-0 items-center gap-1">{!stackHolding && holding}{floatBtn}{enter}</span>
  const actions = stackHolding ? <span className="flex flex-wrap items-center justify-end gap-1">{holding}</span> : null
  const view = <section data-theme={full ? 'dark' : undefined} aria-label={`${name}’s browser`} className={cn('flex min-h-0 flex-1 gap-2', full ? 'relative size-full flex-col items-center justify-center bg-black p-2 landscape:flex-row phone:portrait:pt-14 phone:landscape:pl-[68px] [container-type:size]' : 'flex-col')}>
    {live.error && <ErrorNote message={live.error} />}
    <div className={cn('relative min-h-0 w-full flex-1 overflow-hidden bg-[#0b0d10]', full ? 'size-full' : cn('rounded-xl border', mine ? 'border-ink' : 'border-hair'))}>
      <Screen url={live.liveUrl} control={mine} label={`${name}’s screen`} onInput={input} />
      {!up && <ScreenWaiting state={screenState} reason={live.fatal?.reason} onRetry={retry} />}
    </div>
    {live.busy && !mine && !full && <div className="flex shrink-0 min-w-0 items-center gap-2 px-1 text-xs text-body"><I icon={Cursor01Icon} size={13} className="text-mute" /><span className="truncate">{doing}</span></div>}
    {full && <div className="flex shrink-0 items-center gap-2 landscape:flex-col phone:flex-wrap phone:justify-center">
      {holding}
      <PhoneNav back className="absolute top-0 left-4 hidden phone:grid" onClick={() => setFull(false)} />
      <Button ref={exitButton} variant="ghost" size="icon-sm" className="phone:hidden" aria-label="Exit full screen" title="Exit full screen" onClick={() => setFull(false)}><I icon={MinimizeScreenIcon} size={16} /></Button>
    </div>}
  </section>
  return children({ screen: view, headerActions, actions, full })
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

export type { ScreenState }

const PILL: Record<ScreenState, [string, string]> = {
  wake: ['Starting', 'animate-blink bg-[#9AB7FF]'],
  load: ['Loading', 'animate-blink bg-hue-amber'],
  live: ['Live', 'bg-fail'],
  fail: ['Offline', 'bg-mute-2'],
}

export function ScreenDot({ state, className }: { state: ScreenState; className?: string }) {
  const [word, dot] = PILL[state]
  return <i role="img" aria-label={word} title={word} className={cn('size-[6px] shrink-0 rounded-full', dot, className)} />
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
