import { useEffect, useState, type ReactNode } from 'react'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { PhoneHeader } from '@/components/push-list'
import { PHONE, useMedia } from '@/lib/media'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { PersonFace } from '@/components/custom/person-face'
import { Face, FaceStack } from '@/components/agent-face'
import { useOwner } from '@/lib/queries/people'
import { useAgents } from '@/lib/queries/agents'
import { namesLine, typingLine, usePresence, type AgentLive, type LivePerson } from '@/lib/thread-live'
import { personName } from '@/lib/format'
import { livePose } from '@/lib/face'
import { LIVE_WORD } from '@/lib/stage'
import { cn } from '@/lib/utils'

function nameOf(person: Pick<LivePerson, 'name' | 'email'>): string {
  return person.name && !person.name.includes('@') ? person.name : personName(person.email)
}

const AGENT_WORD: Record<AgentLive['state'], string> = { idle: 'Idle', starting: 'Thinking', thinking: 'Thinking', working: 'Working', replying: 'Replying' }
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
  const pose = (each: Agent) => each.id === agent.id ? livePose(live.state) : 'idle'
  const faces = [
    ...agents.map((each) => ({ key: each.id, name: each.name, face: <Face agent={each} state={pose(each)} size={22} label={each.name} /> })),
    ...people.filter((person) => person.email !== me).map((person) => ({ key: person.id, name: nameOf(person), face: <PersonFace name={nameOf(person)} email={person.email} size={22} /> })),
  ]
  const phone = useMedia(PHONE)
  const [open, setOpen] = useState(false)
  if (!faces.length) return null
  const names = namesLine(faces.map((each) => each.name))
  const trigger = { className: 'flex h-8 items-center rounded-full px-1 transition-opacity hover:opacity-75 phone:min-h-11 phone:min-w-11', 'aria-label': `Here: ${names}` }
  const stack = <FaceStack faces={faces} size={22} max={3} label={names} />
  const rows = <>
    {(agents.length ? agents : [agent]).map((each) => <Row key={each.id} face={<Face agent={each} state={pose(each)} size={24} />} name={each.name} state={each.id === agent.id ? AGENT_WORD[live.state] : AGENT_WORD.idle} tone={each.id === agent.id && live.state === 'replying' ? 'text-success-foreground' : undefined} />)}
    {people.map((person) => <Row key={person.id} face={<PersonFace name={nameOf(person)} email={person.email} size={24} />} name={nameOf(person)} you={person.email === me} state={PERSON_WORD[person.state]} />)}
  </>
  const close = () => setOpen(false)
  if (phone) return <>
    <Button type="button" variant="bare" {...trigger} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>{stack}</Button>
    {open && <Dialog size="full" label="In this thread" onClose={close} className="flex-col">
      <PhoneHeader title="In this thread" label="In this thread" onClose={close} />
      <div className="min-h-0 overflow-auto px-2 pb-2 text-sm">{rows}</div>
    </Dialog>}
  </>
  return <Popover>
    <PopoverTrigger render={<Button type="button" variant="bare" {...trigger} />}>{stack}</PopoverTrigger>
    <PopoverContent className="w-[280px] gap-0 p-2">
      <p className="m-0 px-2 pt-1 pb-1.5 text-xs text-mute">In this thread</p>
      {rows}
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
  return <p role="status" className="absolute bottom-full left-4 m-0 mb-2 flex items-center gap-1.5 text-[13px] text-mute">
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

export const STATUS_ROW = 'flex h-5 min-w-0 items-center gap-2 text-sm text-mute phone:h-auto phone:min-h-5 phone:text-base'

export function WorkStatus({ threadId, from, agentId, thought }: { threadId: string; from: number; agentId: string; thought?: string }) {
  const { agent } = usePresence(threadId)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.floor((now - from) / 1000))
  return <span className={STATUS_ROW} role="status">
    <span className="min-w-0 truncate"><span className="shimmer">{agent.state === 'thinking' && thought ? thought : agent.step ?? LIVE_WORD[agent.state]}</span></span>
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

export function Quiet({ from, busy, children }: { from: number; busy?: boolean; children: ReactNode }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.floor((now - from) / 1000)
  return busy || seconds < QUIET_S ? children : <span className="min-w-0 truncate text-ink">No response for {elapsed(seconds)}</span>
}

const QUIET_S = 60

function elapsed(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}
