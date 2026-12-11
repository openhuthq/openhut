import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowExpand01Icon, Cancel01Icon, ComputerIcon, ComputerRemoveIcon, Cursor01Icon, KeyboardIcon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Button } from '@/components/ui/button'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/error-note'
import { I } from '@/components/kit'
import { LoadingState } from '@/components/loading-state'
import { agentPath } from '@/config/paths'
import { useLive } from '@/features/computer/live'
import { Screen } from '@/features/computer/screen'
import { Face } from '@/components/agent-face'
import { TOUCH, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'

const HOLD_IDLE_S = 120
const FAIL_MS = 90_000
const ACTION_WORDS: Record<string, string> = { navigate: 'Opened', click: 'Clicked', fill: 'Filled in', type: 'Typed', press: 'Pressed a key', scroll: 'Scrolled', snapshot: 'Read the page', gettext: 'Read the text', url: 'Checked the address', title: 'Checked the title', screenshot: 'Took a screenshot', back: 'Went back', forward: 'Went forward', reload: 'Reloaded' }

export function ComputerCard({ agent, open, onTakeOver, onBrowsing }: { agent: Agent; open: boolean; onTakeOver?: () => void; onBrowsing: (browsing: boolean) => void }) {
  const live = useLive(agent.id)
  const [up, setUp] = useState(false)
  const screen = useScreenState({ agent, up })
  useEffect(() => onBrowsing(live.busy), [live.busy, onBrowsing])
  useEffect(() => () => onBrowsing(false), [onBrowsing])
  const host = addressOf(live.page.url).host.replace(/^www\./, '')
  const last = live.actions[0]
  const doing = last ? `${ACTION_WORDS[last.action] ?? last.action}${live.page.title ? ` · ${live.page.title}` : ''}` : live.page.title || host
  return <section aria-label={`${agent.name}’s computer`} hidden={!open} className="flex flex-col gap-2">
    <div className="overflow-hidden rounded-xl border border-hair bg-[#0b0d10]">
      <ComputerHead agent={agent}>
        <ScreenPill state={screen.state} />
        <span className="flex-1" />
        {up && onTakeOver && <Button type="button" size="sm" variant="secondary" onClick={onTakeOver}>Take over</Button>}
        <a href={agentPath({ agentId: agent.id, dialog: 'computer' })} aria-label="Open full size" title="Open full size" className="grid size-8 place-items-center rounded-lg text-mute hover:bg-hover hover:text-ink"><I icon={ArrowExpand01Icon} size={15} /></a>
      </ComputerHead>
      <div className="relative aspect-[16/10]">
        {open && <Screen agentId={agent.id} control={false} label={`${agent.name}’s screen`} onUp={setUp} className={cn(!up && 'invisible')} />}
        {!up && <ScreenWaiting agent={agent} screen={screen} />}
      </div>
    </div>
    {live.busy && <div className="flex min-w-0 items-center gap-2 px-1 text-xs text-body"><I icon={Cursor01Icon} size={13} className="text-mute" /><span className="truncate">{doing}</span></div>}
  </section>
}

export function ComputerDialog({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const live = useLive(agent.id)
  const [up, setUp] = useState(false)
  const screen = useScreenState({ agent, up })
  const [asking, setAsking] = useState(false)
  const keys = useRef<HTMLTextAreaElement>(null)
  const touch = useMedia(TOUCH)
  const [lastInput, setLastInput] = useState(0)
  const [now, setNow] = useState(Date.now())
  const mine = live.mine
  const name = agent.name
  useEffect(() => {
    setAsking(false)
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
  return <Dialog size="full" label="Computer" onClose={onClose} onEscape={mine || asking ? () => setAsking(false) : undefined} className="h-fit max-h-none w-[min(calc(100vw-32px),calc((100dvh-96px)*1.6))] max-w-none flex-col phone:h-dvh phone:max-h-dvh phone:w-screen phone:bg-[#0b0d10]">
    <header className="flex h-11 shrink-0 items-center gap-2 bg-card pr-1.5 pl-3">
      <I icon={ComputerIcon} size={16} className="shrink-0 text-body" />
      <DialogTitle className={cn('truncate text-[13px] font-medium text-ink', mine && 'phone:sr-only')}>{name}’s computer</DialogTitle>
      {mine ? <span className="inline-flex items-center gap-1.5 rounded-full bg-ink px-2 py-0.5 text-[11.5px] font-medium text-card" title={`${name} waits while you use the computer, and carries on after 2 minutes without input.`}>You’re in control<span className="phone:hidden"> · {name} waits</span> <span className="tabular-nums opacity-70">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span></span>
        : live.held ? <span className="text-[11.5px] text-mute">In use in another window</span> : <ScreenPill state={screen.state} />}
      <span className="flex-1" />
      {mine && touch && <Button type="button" variant="ghost" size="icon-sm" aria-label="Keyboard" title="Type on the screen" onClick={() => keys.current?.focus()}><I icon={KeyboardIcon} size={16} /></Button>}
      {mine && <Button type="button" size="sm" variant="secondary" onClick={() => live.hold(false)}>Hand back</Button>}
      <Button variant="ghost" type="button" size="icon-sm" aria-label="Close" title={mine ? 'Close (hands back)' : 'Close (Esc)'} onClick={onClose}><I icon={Cancel01Icon} size={15} /></Button>
    </header>
    {live.error && <ErrorNote message={live.error} />}
    <section className="group relative aspect-[16/10] w-full bg-[#0b0d10] phone:my-auto" aria-label="Computer screen">
      <Screen agentId={agent.id} control={mine} label={`${name}’s screen`} keys={keys} onInput={input} onUp={setUp} className={cn(!up && 'invisible')} />
      {up && !mine && !asking && <Button type="button" variant="bare" aria-label={`Take over ${name}’s computer`} className="absolute inset-0 flex cursor-pointer items-end justify-center pb-6 outline-none" onClick={() => setAsking(true)}>
        <span className="rounded-full bg-[oklch(15%_0_0/.72)] px-3 py-1.5 text-[12.5px] text-white opacity-0 shadow-pop backdrop-blur transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">Click to use it yourself</span>
      </Button>}
      {asking && <div className="absolute inset-0 grid place-items-center bg-[oklch(0%_0_0/.35)] backdrop-blur-[2px]" onClick={() => setAsking(false)}>
        <div role="alertdialog" aria-label={`Take over from ${name}?`} className="flex w-[min(340px,90%)] flex-col items-center gap-3 rounded-2xl bg-card p-5 text-center shadow-dialog" onClick={(event) => event.stopPropagation()}>
          <Face agent={agent} size={40} />
          <div>
            <p className="m-0 text-[15px] font-medium text-ink">Take over from {name}?</p>
            <p className="m-0 mt-1 text-[13px] leading-[1.45] text-mute">{name} waits while you use the computer, to sign in or get past a check, and carries on when you hand back.</p>
          </div>
          <div className="flex w-full gap-2">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setAsking(false)}>Not now</Button>
            <Button type="button" className="flex-1" data-autofocus onClick={() => live.hold(true)}>Take over</Button>
          </div>
        </div>
      </div>}
      {!up && <ScreenWaiting agent={agent} screen={screen} />}
    </section>
  </Dialog>
}

type ScreenState = 'wake' | 'load' | 'live' | 'fail'
type ScreenStatus = { state: ScreenState; retry: () => void }

function useScreenState({ agent, up }: { agent: Agent; up: boolean }): ScreenStatus {
  const [wasAsleep] = useState(agent.asleep)
  const [since, setSince] = useState(Date.now)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (up) return setFailed(false)
    const timer = setTimeout(() => setFailed(true), Math.max(0, since + FAIL_MS - Date.now()))
    return () => clearTimeout(timer)
  }, [up, since])
  const retry = () => {
    setFailed(false)
    setSince(Date.now())
  }
  if (up) return { state: 'live', retry }
  if (failed) return { state: 'fail', retry }
  return { state: wasAsleep ? 'wake' : 'load', retry }
}

const PILL: Record<ScreenState, [string, string]> = {
  wake: ['Waking', 'animate-[blive_1.6s_ease-in-out_infinite] bg-[#9AB7FF]'],
  load: ['Loading', 'animate-[blive_1.2s_ease-in-out_infinite] bg-hue-amber'],
  live: ['Live', 'animate-[blive_1.6s_ease-in-out_infinite] bg-fail'],
  fail: ['Offline', 'bg-mute-2'],
}

function ScreenPill({ state }: { state: ScreenState }) {
  const [word, dot] = PILL[state]
  return <span className={cn('inline-flex shrink-0 items-center gap-1.5 text-[11.5px]', state === 'live' ? 'text-ink' : 'text-mute')}><i className={cn('size-[6px] rounded-full', dot)} />{word}</span>
}

function ComputerHead({ agent, children }: { agent: Agent; children: ReactNode }) {
  return <div className="flex h-11 items-center gap-2 bg-card pr-1.5 pl-3">
    <I icon={ComputerIcon} size={16} className="shrink-0 text-body" />
    <span className="min-w-0 truncate text-[13px] font-medium text-ink">{agent.name}’s computer</span>
    {children}
  </div>
}

function ScreenWaiting({ agent, screen }: { agent: Agent; screen: ScreenStatus }) {
  if (screen.state === 'fail') return <LoadingState screen failed icon={ComputerRemoveIcon} line="Couldn’t load the screen" sub="The computer didn’t answer. Try again in a moment." onRetry={screen.retry} />
  if (screen.state === 'wake') return <LoadingState screen asleep icon={ComputerIcon} line="Waking up the computer…" sub={`${agent.name}’s computer was asleep. This can take up to a minute.`} />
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
