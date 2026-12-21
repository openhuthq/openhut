import { useQueryClient } from '@tanstack/react-query'
import { PhoneNav } from '@/components/phone-nav'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ComputerIcon, ComputerRemoveIcon, Cursor01Icon, FullScreenIcon, KeyboardIcon, MinimizeScreenIcon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { CreditActions } from '@/components/credit-alert'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/error-note'
import { I } from '@/components/ui/icon'
import { LoadingState } from '@/components/loading-state'
import { screenStateOf, useLive, type ScreenFatal, type ScreenState } from '@/features/computer/live'
import { lazyView } from '@/components/error-boundary'
import { PHONE, TOUCH, useMedia } from '@/lib/media'
import { useCredits } from '@/lib/cloud'
import { CREDITS_KEY } from '@/lib/query-keys'
import { withBase } from '@/lib/base'
import { cn } from '@/lib/utils'

const Screen = lazyView(() => import('@/features/computer/screen').then((module) => module.Screen))

const HOLD_IDLE_S = 120
const FAIL_MS = 180_000
const SLOW_MS = 10_000
const ACTION_WORDS: Record<string, string> = { navigate: 'Opened', click: 'Clicked', fill: 'Filled in', type: 'Typed', press: 'Pressed a key', scroll: 'Scrolled', snapshot: 'Read the page', gettext: 'Read the text', url: 'Checked the address', title: 'Checked the title', screenshot: 'Took a screenshot', back: 'Went back', forward: 'Went forward', reload: 'Reloaded' }

// The computer tab: the screen, and its controls for the tab bar. Take over holds the computer in place; closing the tab hands it back.
type ComputerProps = { bot: Bot; control: boolean; sheet?: boolean; onState: (state: ScreenState) => void; onBrowsing: (browsing: boolean) => void; children: (parts: { screen: ReactNode; headerActions: ReactNode; actions: ReactNode; full: boolean }) => ReactNode }

export function ComputerView(props: ComputerProps) {
  const out = useCredits().data?.left === 0
  const { onState, children } = props
  useEffect(() => { if (out) onState('fail') }, [out, onState])
  if (out) return children({ headerActions: null, actions: null, full: false, screen: <section role="alert" className="m-auto flex w-full max-w-md flex-col items-center gap-3 overflow-auto rounded-xl bg-card p-5 text-ink">
    <I icon={ComputerRemoveIcon} size={32} className="text-mute" />
    <strong className="text-base font-medium text-ink">Out of credits</strong>
    <CreditActions />
    <a href={withBase('/settings/usage')} className="text-sm font-medium text-ink underline underline-offset-2">View usage</a>
  </section> })
  return <ConnectedComputer {...props} />
}

function ConnectedComputer({ bot, control, sheet, onState, onBrowsing, children }: ComputerProps) {
  const client = useQueryClient()
  const live = useLive(bot.id)
  const [up, setUp] = useState(false)
  const screen = useScreenState({ bot, up, onCreditsOut: () => void client.invalidateQueries({ queryKey: CREDITS_KEY }) })
  const keys = useRef<HTMLTextAreaElement>(null)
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
  useEffect(() => onState(screen.state), [screen.state, onState])
  // ponytail: switching split tabs unmounts the screen and hands back control; keep it hidden instead if tab-hopping while in control bites.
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
  const left = Math.max(0, HOLD_IDLE_S - Math.round((now - lastInput) / 1000))
  const host = addressOf(live.page.url).host.replace(/^www\./, '')
  const last = live.actions[0]
  const doing = last ? `${ACTION_WORDS[last.action] ?? last.action}${live.page.title ? ` · ${live.page.title}` : ''}` : live.page.title || host
  const holding = mine
    ? <span className={cn('flex items-center gap-1.5 phone:contents', full && 'landscape:flex-col landscape:phone:flex')}>
      <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11.5px] font-medium whitespace-nowrap', full ? 'bg-white text-black' : 'bg-ink text-card')} title={`${name} waits while you use the computer, and carries on after 2 minutes without input.`}>You’re in control <span className="tabular-nums opacity-70">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span></span>
      {touch && <Button variant="ghost" size="icon-sm" aria-label="Keyboard" title="Type on the screen" onClick={() => keys.current?.focus()}><I icon={KeyboardIcon} size={16} /></Button>}
      <Button size="sm" variant="secondary" onClick={() => live.hold(false)}>Hand back</Button>
    </span>
    : live.held ? <span className="text-[11.5px] whitespace-nowrap text-mute">In use in another window</span>
      : control && <Button size="sm" variant="secondary" disabled={!up} title={`${name} waits while you use the computer, to sign in or get past a check, and carries on when you hand back.`} onClick={() => live.hold(true)}>Take over</Button>
  const enter = sheet && up && <Button ref={fullButton} variant="ghost" size="icon-sm" aria-label="Full screen" title="Full screen" onClick={() => setFull(true)}><I icon={FullScreenIcon} size={16} /></Button>
  // Keep the takeover timer and keyboard together below the title on narrow screens.
  const narrow = useMedia('(max-width: 560px)')
  const compact = useMedia(PHONE) && sheet
  const inline = compact && !(mine && narrow)
  const headerActions = compact && (enter || (inline && holding)) && <span className="flex shrink-0 items-center gap-1">{inline && holding}{enter}</span>
  const actions = !inline && (holding || (!compact && enter)) && <span className="flex flex-wrap items-center justify-end gap-1">{holding}{!compact && enter}</span>
  const view = <section data-theme={full ? 'dark' : undefined} aria-label={`${name}’s computer`} className={cn('flex gap-2', full ? 'relative size-full flex-col items-center justify-center bg-black p-2 landscape:flex-row phone:portrait:pt-14 phone:landscape:pl-[68px] [container-type:size]' : 'flex-col')}>
    {live.error && <ErrorNote message={live.error} />}
    <div className={cn('mx-auto w-full overflow-hidden bg-[#0b0d10]', full ? 'max-w-[160cqh] landscape:min-w-0 landscape:flex-1' : cn('rounded-xl border', sheet ? 'max-w-[160cqh]' : 'max-w-[calc((100dvh-5.5rem)*1.6)]', mine ? 'border-ink' : 'border-hair'))}>
      <div className="relative aspect-[16/10] min-h-[min(15rem,100cqh)]">
        <Screen botId={bot.id} control={mine} label={`${name}’s screen`} keys={keys} retryNonce={screen.retryNonce} stopped={screen.state === 'fail'} onInput={input} onUp={setUp} onFatal={screen.fail} className={cn(!up && 'invisible')} />
        {!up && <ScreenWaiting bot={bot} screen={screen} />}
      </div>
    </div>
    {live.busy && !mine && !full && <div className="flex min-w-0 items-center gap-2 px-1 text-xs text-body"><I icon={Cursor01Icon} size={13} className="text-mute" /><span className="truncate">{doing}</span></div>}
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

export function ComputerWatch({ botId, onBrowsing }: { botId: string; onBrowsing: (browsing: boolean) => void }) {
  const live = useLive(botId)
  useEffect(() => onBrowsing(live.busy), [live.busy, onBrowsing])
  useEffect(() => () => onBrowsing(false), [onBrowsing])
  return null
}

export type { ScreenState }
type ScreenStatus = { state: ScreenState; asleep: boolean; reason?: string; retryNonce: number; fail: (error: ScreenFatal) => void; retry: () => void }

function useScreenState({ bot, up, onCreditsOut }: { bot: Bot; up: boolean; onCreditsOut: () => void }): ScreenStatus {
  const [run, setRun] = useState(() => ({ since: Date.now(), asleep: bot.asleep, slow: false, failed: false, fatal: undefined as ScreenFatal | undefined, nonce: 0 }))
  const wasUp = useRef(up)
  useEffect(() => {
    if (up) {
      wasUp.current = true
      setRun((cur) => cur.failed || cur.slow || cur.asleep || cur.fatal ? { ...cur, asleep: false, slow: false, failed: false, fatal: undefined } : cur)
      return
    }
    if (wasUp.current) {
      wasUp.current = false
      setRun((cur) => ({ ...cur, since: Date.now(), asleep: bot.asleep, slow: false, failed: false }))
      return
    }
    if (run.fatal) return
    const timer = setTimeout(() => setRun((cur) => ({ ...cur, failed: true })), Math.max(0, run.since + FAIL_MS - Date.now()))
    const waking = setTimeout(() => setRun((cur) => ({ ...cur, slow: true })), Math.max(0, run.since + SLOW_MS - Date.now()))
    return () => { clearTimeout(timer); clearTimeout(waking) }
  }, [up, run.since, run.fatal, bot.asleep])
  const fail = (error: ScreenFatal) => {
    setRun((cur) => ({ ...cur, fatal: error }))
    if (error.code === 4402) onCreditsOut()
  }
  const retry = () => setRun((cur) => ({ since: Date.now(), asleep: bot.asleep, slow: false, failed: false, fatal: undefined, nonce: cur.nonce + 1 }))
  const state = screenStateOf({ up, failed: run.failed, fatal: run.fatal, asleep: run.asleep, slow: run.slow })
  return { state, asleep: run.asleep, reason: run.fatal?.reason, retryNonce: run.nonce, fail, retry }
}

const PILL: Record<ScreenState, [string, string]> = {
  wake: ['Waking', 'animate-blink bg-[#9AB7FF]'],
  load: ['Loading', 'animate-blink bg-hue-amber'],
  live: ['Live', 'bg-fail'],
  fail: ['Offline', 'bg-mute-2'],
}

export function ScreenDot({ state, className }: { state: ScreenState; className?: string }) {
  const [word, dot] = PILL[state]
  return <i role="img" aria-label={word} title={word} className={cn('size-[6px] shrink-0 rounded-full', dot, className)} />
}

function ScreenWaiting({ bot, screen }: { bot: Bot; screen: ScreenStatus }) {
  if (screen.state === 'fail') return <LoadingState screen failed icon={ComputerRemoveIcon} line="Couldn’t load the screen" sub={screen.reason || 'The computer didn’t answer. Try again in a moment.'} onRetry={screen.retry} />
  if (screen.state === 'wake') return <LoadingState screen asleep icon={ComputerIcon} line="Waking up the computer…" sub={screen.asleep ? `${bot.name}’s computer was asleep. This can take up to a minute.` : 'This can take up to a minute.'} />
  return <LoadingState screen icon={ComputerIcon} line="Loading the screen…" />
}

function addressOf(url: string) {
  try {
    const parsed = new URL(url)
    return { host: parsed.host }
  } catch {
    return { host: url }
  }
}
