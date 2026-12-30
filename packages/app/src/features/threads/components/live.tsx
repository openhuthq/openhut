import { cloneElement, useEffect, useRef, useState, type ComponentProps, type ReactElement, type ReactNode } from 'react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { workLine } from '@openhut/common/threads/destination.ts'
import { steadyFor } from '@openhut/common/threads/steady.ts'
import { Press } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { PhoneHeader } from '@/components/push-list'
import { PHONE, useMedia } from '@/lib/media'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { PersonFace } from '@/components/person-face'
import { Face, FaceStack } from '@/components/bot-face'
import { StatusMark } from '@/components/status-mark'
import { useOwner } from '@/db/people'
import { useBots } from '@/db/bots'
import { namesLine, typingLine, usePresence, type BotLive, type LivePerson } from '@/db/presence'
import { personName } from '@/lib/format'
import { livePose } from '@/lib/face'
import { cn } from '@/lib/utils'

function nameOf(person: Pick<LivePerson, 'name' | 'email'>): string {
  return person.name && !person.name.includes('@') ? person.name : personName(person.email)
}

const BOT_WORD: Record<BotLive['state'], string> = { idle: 'Idle', starting: 'Thinking', thinking: 'Thinking', working: 'Working', replying: 'Replying' }
const PERSON_WORD: Record<LivePerson['state'], string> = { viewing: 'Viewing', typing: 'Typing' }

function useWorkingBot({ threadId, fallback }: { threadId: string; fallback: Bot }): Bot {
  const id = usePresence(threadId).agent.agentId
  return useBots().data?.find((each) => each.id === id) ?? fallback
}

export function PresenceFaces({ bot: viewed, threadId, members }: { bot: Bot; threadId: string; members: string[] }) {
  const { people, agent: live } = usePresence(threadId)
  const bot = useWorkingBot({ threadId, fallback: viewed })
  const all = useBots().data ?? []
  const me = useOwner()
  const bots = members.length > 1 ? members.flatMap((id) => all.find((each) => each.id === id) ?? []) : []
  const pose = (each: Bot) => each.id === bot.id ? livePose(live.state) : 'idle'
  const faces = [
    ...bots.map((each) => ({ key: each.id, name: each.name, face: <Face bot={each} state={pose(each)} size={22} label={each.name} /> })),
    ...people.filter((person) => person.email !== me).map((person) => ({ key: person.id, name: nameOf(person), face: <PersonFace name={nameOf(person)} email={person.email} size={22} /> })),
  ]
  if (!faces.length) return null
  const names = namesLine(faces.map((each) => each.name))
  return <Peek title="In this chat" trigger={<Press aria-label={`Here: ${names}`} className="flex h-8 items-center rounded-full px-1 transition-opacity hover:opacity-75 phone:min-h-11 phone:min-w-11"><FaceStack faces={faces} size={22} max={3} label={names} /></Press>}>{() => <>
    {(bots.length ? bots : [bot]).map((each) => <Row key={each.id} face={<Face bot={each} state={pose(each)} size={24} />} name={each.name} state={each.id === bot.id ? BOT_WORD[live.state] : BOT_WORD.idle} tone={each.id === bot.id && live.state === 'replying' ? 'text-success-foreground' : undefined} />)}
    {people.map((person) => <Row key={person.id} face={<PersonFace name={nameOf(person)} email={person.email} size={24} />} name={nameOf(person)} you={person.email === me} state={PERSON_WORD[person.state]} />)}
  </>}</Peek>
}

export function Peek({ title, trigger, children }: { title: string; trigger: ReactElement<ComponentProps<typeof Press>>; children: (close: () => void) => ReactNode }) {
  const phone = useMedia(PHONE)
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  if (phone) return <>
    {cloneElement(trigger, { 'aria-haspopup': 'dialog', 'aria-expanded': open, onClick: () => setOpen(true) })}
    {open && <Dialog size="full" label={title} onClose={close} className="flex-col">
      <PhoneHeader title={title} label={title} onClose={close} />
      <div className="min-h-0 overflow-auto px-2 pb-2 text-sm">{children(close)}</div>
    </Dialog>}
  </>
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger render={trigger} />
    <PopoverContent className="max-h-[min(400px,var(--available-height))] w-[280px] gap-0 overflow-y-auto p-2">
      <p className="m-0 px-2.5 pt-1 pb-1.5 text-xs text-mute">{title}</p>
      {children(close)}
    </PopoverContent>
  </Popover>
}

function Row({ face, name, you, state, tone }: { face: ReactNode; name: string; you?: boolean; state: string; tone?: string }) {
  return <div className="flex h-9 items-center gap-2.5 px-2.5 text-caption">
    {face}
    <span className="min-w-0 flex-1 truncate text-ink">{name}{you && <span className="text-mute"> (you)</span>}</span>
    <span className={cn('shrink-0 text-mute', tone)}>{state}</span>
  </div>
}

export function TypingNow({ threadId }: { threadId: string }) {
  const me = useOwner()
  const typing = usePresence(threadId).typing.filter((person) => person.email !== me)
  if (!typing.length) return null
  return <p role="status" className="absolute right-4 bottom-full m-0 mb-2 flex items-center gap-1.5 text-caption text-mute">
    <span className="flex items-center gap-0.5">{typing.slice(0, 3).map((person) => <PersonFace key={person.id} name={nameOf(person)} email={person.email} size={18} />)}</span>
    {typingLine(typing.map((person) => nameOf(person).split(' ')[0]))}…
  </p>
}

export function SeenBy({ threadId }: { threadId: string }) {
  const me = useOwner()
  const others = usePresence(threadId).people.filter((person) => person.email !== me)
  if (!others.length) return null
  return <span className="inline-flex items-center gap-1.5 text-xs text-mute">
    Seen by<FaceStack overlap size={14} label={namesLine(others.map((person) => nameOf(person)))} faces={others.map((person) => ({ key: person.id, name: nameOf(person), face: <PersonFace name={nameOf(person)} email={person.email} size={14} /> }))} />
  </span>
}

function useSeconds(from: number) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return Math.max(0, Math.floor((now - from) / 1000))
}

export function ActivityTime({ from, className }: { from: number; className?: string }) {
  const seconds = useSeconds(from)
  return seconds >= 5 ? <span className={cn('shrink-0 whitespace-nowrap text-mute tabular-nums', className)}>{elapsed(seconds)}</span> : null
}

export function WorkingFace({ bot, still }: { bot: Bot; still?: boolean }) {
  return <Face bot={bot} state={still ? 'idle' : 'activity'} size={22} label={bot.name} />
}

export function CommandLine({ bot, at, command: { title, startedAt } }: { bot: Bot; at: string; command: { title: string; startedAt?: string } }) {
  const word = useSteady({ word: title, at })
  return <span role="status" className="flex min-h-[22px] min-w-0 items-center gap-2.5 text-sm text-mute">
    <WorkingFace bot={bot} /><span className="min-w-0 truncate"><span className="shimmer">{word}</span></span>{startedAt && <ActivityTime from={Date.parse(startedAt)} />}
  </span>
}

export function LiveLine({ bot, threadId, line: { state, text, reason } }: { bot: Bot; threadId: string; line: NonNullable<ReturnType<typeof workLine>> }) {
  const worker = useWorkingBot({ threadId, fallback: bot })
  const working = state === 'working'
  return <span role="status" className={cn('flex min-h-[22px] min-w-0 gap-2.5 text-sm text-mute', working ? 'items-center' : 'items-start')}>
    {working ? <Face bot={worker} state="activity" size={22} label={worker.name} /> : <span className="grid h-[1lh] shrink-0 place-items-center"><StatusMark mark={state} label="" /></span>}
    <span className="min-w-0 wrap-anywhere"><span className={working ? 'shimmer' : 'text-ink'}>{text}</span>{reason && ` · ${reason}`}</span>
  </span>
}

const lines = new Map<string, string>()

// Quick steps would only flash their names, so each word stays a moment, also when another line takes over its place.
function useSteady({ word, at: place }: { word: string; at: string }): string {
  const [shown, setShown] = useState(() => lines.has(place) ? { word: lines.get(place)!, at: Date.now() } : { word, at: 0 })
  useEffect(() => {
    lines.set(place, shown.word)
    return () => { lines.delete(place) }
  }, [place, shown.word])
  useEffect(() => {
    if (word === shown.word) return
    const timer = setTimeout(() => setShown({ word, at: Date.now() }), steadyFor({ since: shown.at }))
    return () => clearTimeout(timer)
  }, [word, shown])
  return shown.word
}

const HOLD_MS = 1000

// The answer to a job starts a moment after the job ends. The line stays until then, unless it was stopped. When the bot itself was on it, nothing comes after.
export function useHeld<T extends { own?: boolean }>({ line, off }: { line: T | undefined; off: boolean }): T | undefined {
  const on = !!line
  const [kept, setKept] = useState(on)
  const last = useRef(line)
  useEffect(() => { if (line) last.current = line.own ? undefined : line })
  useEffect(() => {
    if (on || off) return setKept(on)
    const timer = setTimeout(() => setKept(false), HOLD_MS)
    return () => clearTimeout(timer)
  }, [on, off])
  return line ?? (kept && !off ? last.current : undefined)
}

export function WorkStatus({ description, at, from, busy }: { description: string; at: string; from: number; busy: boolean }) {
  const word = useSteady({ word: description, at })
  const seconds = useSeconds(from)
  if (!busy && seconds >= QUIET_S) return <span className="min-w-0 truncate text-ink">No response for {elapsed(seconds)}</span>
  return <span className="flex h-5 min-w-0 items-center gap-2 text-sm text-mute phone:h-auto phone:min-h-5">
    <span className="min-w-0 truncate"><span className="shimmer">{word}</span></span>
    {seconds >= 5 && <span className="shrink-0 whitespace-nowrap tabular-nums">{elapsed(seconds)}</span>}
  </span>
}

const QUIET_S = 60

function elapsed(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}
