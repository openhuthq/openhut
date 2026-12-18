import { PhoneNav } from '@/components/phone-nav'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ComputerIcon, ComputerRemoveIcon, Cursor01Icon, FullScreenIcon, KeyboardIcon, MinimizeScreenIcon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { CreditActions } from '@/components/credit-alert'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/error-note'
import { I } from '@/components/kit'
import { LoadingState } from '@/components/loading-state'
import { useLive } from '@/features/computer/live'
import { Screen } from '@/features/computer/screen'
import { PHONE, TOUCH, useMedia } from '@/lib/media'
import { useCredits } from '@/lib/cloud'
import { withBase } from '@/lib/base'
import { cn } from '@/lib/utils'

const HOLD_IDLE_S = 120
const FAIL_MS = 180_000
const SLOW_MS = 10_000
const ACTION_WORDS: Record<string, string> = { navigate: 'Opened', click: 'Clicked', fill: 'Filled in', type: 'Typed', press: 'Pressed a key', scroll: 'Scrolled', snapshot: 'Read the page', gettext: 'Read the text', url: 'Checked the address', title: 'Checked the title', screenshot: 'Took a screenshot', back: 'Went back', forward: 'Went forward', reload: 'Reloaded' }

// The computer tab: the screen, and its controls for the tab bar. Take over holds the computer in place; closing the tab hands it back.
type ComputerProps = { agent: Agent; control: boolean; sheet?: boolean; onState: (state: ScreenState) => void; onBrowsing: (browsing: boolean) => void; children: (parts: { screen: ReactNode; headerActions: ReactNode; actions: ReactNode; full: boolean }) => ReactNode }

export function ComputerView(props: ComputerProps) {
  const out = useCredits().data?.left === 0
  const { onState, children } = props
  useEffect(() => { if (out) onState('fail') }, [out, onState])
  if (out) return children({ headerActions: null, actions: null, full: false, screen: <section role="alert" className="m-auto flex w-full max-w-md flex-col items-center gap-3 overflow-auto rounded-xl bg-card p-5 text-ink">
    <I icon={ComputerRemoveIcon} size={32} className="text-mute" />
    <strong className="text-base font-medium text-ink">Out of credits</strong>
    <CreditActions agent={props.agent} />
    <a href={withBase('/settings/billing')} className="text-sm font-medium text-ink underline underline-offset-2">View billing</a>
  </section> })
  return <ConnectedComputer {...props} />
}

function ConnectedComputer({ agent, control, sheet, onState, onBrowsing, children }: ComputerProps) {
  const live = useLive(agent.id)
  const [up, setUp] = useState(false)
  const screen = useScreenState({ agent, up })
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
  const name = agent.name
  useEffect(() => onBrowsing(live.busy), [live.busy, onBrowsing])
  useEffect(() => () => onBrowsing(false), [onBrowsing])
  useEffect(() => onState(screen.state), [screen.state, onState])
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
      {touch && <Button type="button" variant="ghost" size="icon-sm" className={cn(full && 'text-white hover:bg-white/10')} aria-label="Keyboard" title="Type on the screen" onClick={() => keys.current?.focus()}><I icon={KeyboardIcon} size={16} /></Button>}
      <Button type="button" size="sm" variant="secondary" className={cn('phone:px-2', full && 'bg-white text-black hover:bg-white/90')} onClick={() => live.hold(false)}>Hand back</Button>
    </span>
    : live.held ? <span className="text-[11.5px] whitespace-nowrap text-mute">In use in another window</span>
      : control && up && <Button type="button" size="sm" variant="secondary" className="phone:px-1.5" title={`${name} waits while you use the computer, to sign in or get past a check, and carries on when you hand back.`} onClick={() => live.hold(true)}>Take over</Button>
  const enter = sheet && up && <Button ref={fullButton} type="button" variant="ghost" size="icon-sm" aria-label="Full screen" title="Full screen" onClick={() => setFull(true)}><I icon={FullScreenIcon} size={16} /></Button>
  // Keep the takeover timer and keyboard together below the title on narrow screens.
  const narrow = useMedia('(max-width: 560px)')
  const compact = useMedia(PHONE) && sheet
  const inline = compact && !(mine && narrow)
  const headerActions = compact && (enter || (inline && holding)) && <span className="flex shrink-0 items-center gap-1">{inline && holding}{enter}</span>
  const actions = !inline && (holding || (!compact && enter)) && <span className="flex flex-wrap items-center justify-end gap-1">{holding}{!compact && enter}</span>
  const view = <section aria-label={`${name}’s computer`} className={cn('flex gap-2', full ? 'relative size-full flex-col items-center justify-center bg-black p-2 landscape:flex-row phone:portrait:pt-14 phone:landscape:pl-[68px] [container-type:size]' : 'flex-col')}>
    {live.error && <ErrorNote message={live.error} />}
    <div className={cn('mx-auto w-full overflow-hidden bg-[#0b0d10]', full ? 'max-w-[160cqh] landscape:min-w-0 landscape:flex-1' : cn('rounded-xl border', sheet ? 'max-w-[160cqh]' : 'max-w-[calc((100dvh-5.5rem)*1.6)]', mine ? 'border-ink' : 'border-hair'))}>
      <div className={cn('relative aspect-[16/10]', !up && 'min-h-[min(15rem,100cqh)]')}>
        <Screen agentId={agent.id} control={mine} label={`${name}’s screen`} keys={keys} onInput={input} onUp={setUp} className={cn(!up && 'invisible')} />
        {!up && <ScreenWaiting agent={agent} screen={screen} />}
      </div>
    </div>
    {live.busy && !mine && !full && <div className="flex min-w-0 items-center gap-2 px-1 text-xs text-body"><I icon={Cursor01Icon} size={13} className="text-mute" /><span className="truncate">{doing}</span></div>}
    {full && <div className="flex shrink-0 items-center gap-2 landscape:flex-col phone:flex-wrap phone:justify-center">
      {holding}
      <PhoneNav back className="absolute top-0 left-4 hidden phone:grid" onClick={() => setFull(false)} />
      <Button ref={exitButton} type="button" variant="ghost" size="icon-sm" className="text-white hover:bg-white/10 phone:hidden" aria-label="Exit full screen" title="Exit full screen" onClick={() => setFull(false)}><I icon={MinimizeScreenIcon} size={16} /></Button>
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

export function ComputerWatch({ agentId, onBrowsing }: { agentId: string; onBrowsing: (browsing: boolean) => void }) {
  const live = useLive(agentId)
  useEffect(() => onBrowsing(live.busy), [live.busy, onBrowsing])
  useEffect(() => () => onBrowsing(false), [onBrowsing])
  return null
}

export type ScreenState = 'wake' | 'load' | 'live' | 'fail'
type ScreenStatus = { state: ScreenState; asleep: boolean; retry: () => void }

function useScreenState({ agent, up }: { agent: Agent; up: boolean }): ScreenStatus {
  const [wasAsleep] = useState(agent.asleep)
  const [since, setSince] = useState(Date.now)
  const [failed, setFailed] = useState(false)
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (up) return setFailed(false)
    const timer = setTimeout(() => setFailed(true), Math.max(0, since + FAIL_MS - Date.now()))
    const waking = setTimeout(() => setSlow(true), SLOW_MS)
    return () => { clearTimeout(timer); clearTimeout(waking) }
  }, [up, since])
  const retry = () => {
    setFailed(false)
    setSince(Date.now())
  }
  if (up) return { state: 'live', asleep: wasAsleep, retry }
  if (failed) return { state: 'fail', asleep: wasAsleep, retry }
  return { state: wasAsleep || slow ? 'wake' : 'load', asleep: wasAsleep, retry }
}

const PILL: Record<ScreenState, [string, string]> = {
  wake: ['Waking', 'animate-[blive_1.6s_ease-in-out_infinite] bg-[#9AB7FF]'],
  load: ['Loading', 'animate-[blive_1.2s_ease-in-out_infinite] bg-hue-amber'],
  live: ['Live', 'animate-[blive_1.6s_ease-in-out_infinite] bg-fail'],
  fail: ['Offline', 'bg-mute-2'],
}

export function ScreenDot({ state, className }: { state: ScreenState; className?: string }) {
  const [word, dot] = PILL[state]
  return <i role="img" aria-label={word} title={word} className={cn('size-[6px] shrink-0 rounded-full', dot, className)} />
}

function ScreenWaiting({ agent, screen }: { agent: Agent; screen: ScreenStatus }) {
  if (screen.state === 'fail') return <LoadingState screen failed icon={ComputerRemoveIcon} line="Couldn’t load the screen" sub="The computer didn’t answer. Try again in a moment." onRetry={screen.retry} />
  if (screen.state === 'wake') return <LoadingState screen asleep icon={ComputerIcon} line="Waking up the computer…" sub={screen.asleep ? `${agent.name}’s computer was asleep. This can take up to a minute.` : 'This can take up to a minute.'} />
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
