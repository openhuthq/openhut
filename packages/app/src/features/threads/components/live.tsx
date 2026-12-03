import { useEffect, useState, type ReactNode } from 'react'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Dots } from '@/components/kit'
import { AGENT_ORB, Orb } from '@/components/orb'
import { PersonFace } from '@/components/custom/person-face'
import { Face } from '@/components/agent-face'
import { useOwner } from '@/lib/queries/people'
import { useAgents } from '@/lib/queries/agents'
import { namesLine, typingLine, usePresence, type AgentLive, type LivePerson } from '@/lib/thread-live'
import { personName } from '@/lib/format'
import { LIVE_WORD } from '@/lib/stage'
import { cn } from '@/lib/utils'

function nameOf(person: Pick<LivePerson, 'name' | 'email'>): string {
  return person.name && !person.name.includes('@') ? person.name : personName(person.email)
}

function answeringLine({ answering, people }: { answering: string[]; people: LivePerson[] }): string {
  return namesLine(answering.map((who) => {
    const person = people.find((each) => each.email === who)
    if (person) return nameOf(person)
    return who.includes('@') ? personName(who) : who
  }))
}

const AGENT_WORD: Record<AgentLive['state'], string> = { idle: 'Idle', starting: 'Starting', thinking: 'Working', working: 'Working', replying: 'Replying' }
const PERSON_WORD: Record<LivePerson['state'], string> = { viewing: 'Viewing', typing: 'Typing' }

export function useWorkingAgent({ threadId, fallback }: { threadId: string; fallback: Agent }): Agent {
  const id = usePresence(threadId).agent.agentId
  return useAgents().data?.find((each) => each.id === id) ?? fallback
}

export function PresenceFaces({ agent: viewed, threadId, members }: { agent: Agent; threadId: string; members: string[] }) {
  const { people, agent: live } = usePresence(threadId)
  const agent = useWorkingAgent({ threadId, fallback: viewed })
  const all = useAgents().data ?? []
  const me = useOwner()
  const agents = members.length > 1 ? members.flatMap((id) => all.find((each) => each.id === id) ?? []) : []
  const faces = [
    ...agents.map((each) => ({ key: each.id, name: each.name, face: <Face agent={each} size={22} label={each.name} /> })),
    ...people.filter((person) => person.email !== me).map((person) => ({ key: person.id, name: nameOf(person), face: <PersonFace name={nameOf(person)} email={person.email} size={22} /> })),
  ]
  if (!faces.length) return null
  const shown = faces.length > 3 ? faces.slice(0, 2) : faces
  return <Popover>
    <PopoverTrigger render={<Button type="button" variant="bare" className="flex h-8 items-center gap-1 rounded-full px-1 transition-opacity hover:opacity-75" aria-label={`Here: ${namesLine(faces.map((each) => each.name))}`} />}>
      {shown.map((each) => <span key={each.key} title={each.name} className="flex">{each.face}</span>)}
      {faces.length > 3 && <span title={namesLine(faces.slice(2).map((each) => each.name))} className="grid size-[22px] place-items-center rounded-full bg-soft text-[10.5px] font-semibold text-body">+{faces.length - 2}</span>}
    </PopoverTrigger>
    <PopoverContent className="w-[280px] gap-0 p-2">
      <p className="m-0 px-2 pt-1 pb-1.5 text-[12px] text-mute">In this thread</p>
      {(agents.length ? agents : [agent]).map((each) => <Row key={each.id} face={<Face agent={each} size={24} />} name={each.name} state={each.id === agent.id ? AGENT_WORD[live.state] : AGENT_WORD.idle} tone={each.id === agent.id && live.state === 'replying' ? 'text-success-foreground' : undefined} />)}
      {people.map((person) => <Row key={person.id} face={<PersonFace name={nameOf(person)} email={person.email} size={24} />} name={nameOf(person)} you={person.email === me} state={PERSON_WORD[person.state]} />)}
    </PopoverContent>
  </Popover>
}

function Row({ face, name, you, state, tone }: { face: ReactNode; name: string; you?: boolean; state: string; tone?: string }) {
  return <div className="flex h-9 items-center gap-2.5 px-2 text-[13px]">
    {face}
    <span className="min-w-0 flex-1 truncate text-ink">{name}{you && <span className="text-mute"> (you)</span>}</span>
    <span className={cn('shrink-0 text-mute', tone)}>{state}</span>
  </div>
}

export function TypingNow({ threadId }: { threadId: string }) {
  const me = useOwner()
  const typing = usePresence(threadId).typing.filter((person) => person.email !== me)
  if (!typing.length) return null
  return <p role="status" className="absolute bottom-full left-4 m-0 mb-2 flex items-center gap-1.5 text-[12.5px] text-mute">
    <span className="flex items-center gap-0.5">{typing.slice(0, 3).map((person) => <PersonFace key={person.id} name={nameOf(person)} email={person.email} size={18} />)}</span>
    {typingLine(typing.map((person) => nameOf(person).split(' ')[0]))}…
  </p>
}

export function SeenBy({ threadId }: { threadId: string }) {
  const me = useOwner()
  const others = usePresence(threadId).people.filter((person) => person.email !== me)
  if (!others.length) return null
  return <span className="inline-flex items-center gap-1.5 text-[12px] text-mute" title={namesLine(others.map((person) => nameOf(person)))}>
    Seen by<span className="flex items-center">{others.map((person) => <span key={person.id} className="-ml-1 first:ml-0"><PersonFace name={nameOf(person)} email={person.email} size={14} /></span>)}</span>
  </span>
}

export function AnsweringFaces({ threadId, badge = false }: { threadId: string; badge?: boolean }) {
  const { people, agent } = usePresence(threadId)
  const answering = agent.answering ?? []
  if (!answering.length) return null
  const label = `Answering ${answeringLine({ answering, people })}`
  return <span role="img" aria-label={label} title={label} className="flex shrink-0 items-center">
    {answering.slice(0, 3).map((who) => {
      const person = people.find((each) => each.email === who)
      const name = person ? nameOf(person) : personName(who)
      return <span key={who} className="-ml-1 flex rounded-full bg-card shadow-[0_0_0_2px_var(--card)] first:ml-0"><PersonFace name={name} email={who} size={badge ? 14 : 16} /></span>
    }).slice(0, badge ? 1 : 3)}
  </span>
}

export function LiveTitle({ threadId, inline = false }: { threadId: string; inline?: boolean }) {
  const me = useOwner()
  const { people, agent } = usePresence(threadId)
  const answering = (agent.answering ?? []).filter((who) => who !== me)
  return <span className="flex min-w-0 items-center gap-2 text-[12.5px]">
    {answering.length > 0 && <span className={cn('truncate', inline ? 'text-mute' : 'text-body')}>{inline && <span aria-hidden className="mr-2">·</span>}Answering {answeringLine({ answering, people })}</span>}
    {people.length > 1 && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success-subtle px-2 py-0.5 text-[11.5px] text-success-foreground"><i className="size-1.5 rounded-full bg-pass" />Live · {people.length} watching</span>}
  </span>
}

export function useLiveLine(threadId: string): ReactNode {
  const me = useOwner()
  const { people, typing, agent } = usePresence(threadId)
  const others = typing.filter((person) => person.email !== me)
  const answering = (agent.answering ?? []).filter((who) => who !== me)
  if (agent.state === 'replying') return <span className="min-w-0 truncate text-success-foreground">{answering.length ? `Answering ${answeringLine({ answering, people })}` : 'Answering…'}</span>
  if (others.length) return <span className="flex min-w-0 items-center gap-1.5"><span className="truncate">{typingLine(others.map((person) => nameOf(person)))}</span><span className="shrink-0 opacity-60"><Dots /></span></span>
  return null
}

export function endTurnTimer(threadId: string) {
  for (const key of ROWS.keys()) if (key.startsWith(`${threadId}:`)) ROWS.delete(key)
  keepRows()
}

const ROWS_KEY = 'openhut.turnRows'
const ROW_MAX_MS = 2 * 60 * 60 * 1000
const ROWS = new Map<string, number>(storedRows())

function storedRows(): [string, number][] {
  try {
    const rows = Object.entries(JSON.parse(localStorage.getItem(ROWS_KEY) ?? '{}') as Record<string, number>)
    return rows.filter(([, at]) => typeof at === 'number' && Date.now() - at < ROW_MAX_MS)
  } catch { return [] }
}

function keepRows() {
  try { localStorage.setItem(ROWS_KEY, JSON.stringify(Object.fromEntries(ROWS))) } catch { return }
}

export function restartRow({ threadId, agentId }: { threadId: string; agentId: string }) {
  ROWS.delete(`${threadId}:${agentId}`)
  keepRows()
}

export function rowStart(key: string): number {
  const at = ROWS.get(key)
  if (at !== undefined) return at
  ROWS.set(key, Date.now())
  keepRows()
  return ROWS.get(key) ?? Date.now()
}
export const STATUS_ROW = 'flex h-5 min-w-0 items-center gap-2 text-[13px] text-mute phone:h-auto phone:min-h-5 phone:text-[15px]'

export function WorkStatus({ threadId, agentId }: { threadId: string; agentId: string }) {
  const { agent } = usePresence(threadId)
  const from = rowStart(`${threadId}:${agentId}`)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.floor((now - from) / 1000))
  return <span className={STATUS_ROW} role="status">
    <Orb state={AGENT_ORB[agent.state]} className="-mx-[3px]" />
    <span className="truncate text-body">{agent.step ?? LIVE_WORD[agent.state]}…</span>
    {seconds >= 5 && <span className="shrink-0 tabular-nums">{elapsed(seconds)}</span>}
  </span>
}

export function Since({ from }: { from: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.floor((now - from) / 1000))
  return seconds >= 5 ? <span className="shrink-0 tabular-nums">{elapsed(seconds)}</span> : null
}

function elapsed(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

const RETRIED_KEY = 'openhut.retried'
const RETRIED = new Set<string>(storedRetried())

function storedRetried(): string[] {
  try { return (JSON.parse(localStorage.getItem(RETRIED_KEY) ?? '[]') as unknown[]).filter((key): key is string => typeof key === 'string') } catch { return [] }
}

function keepRetried() {
  try { localStorage.setItem(RETRIED_KEY, JSON.stringify([...RETRIED])) } catch { return }
}

export function markRetried({ threadId, agentId }: { threadId: string; agentId: string }) {
  RETRIED.add(`${threadId}:${agentId}`)
  keepRetried()
}

export function clearRetried(threadId: string) {
  for (const key of RETRIED) if (key.startsWith(`${threadId}:`)) RETRIED.delete(key)
  keepRetried()
}

export function failedAgain({ threadId, agentId }: { threadId: string; agentId: string }): boolean {
  return RETRIED.has(`${threadId}:${agentId}`)
}
