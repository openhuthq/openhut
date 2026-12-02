import { useEffect, useRef, useState, type RefObject } from 'react'
import { Face } from '@/components/agent-face'
import { PersonFace } from '@/components/custom/person-face'
import { useAgents } from '@/lib/queries/agents'
import { useOwner, usePeople } from '@/lib/queries/people'
import { mentionParts } from '@/features/threads/members'
import { cn } from '@/lib/utils'

export function MentionLayer({ box, className }: { box: RefObject<HTMLTextAreaElement | null>; className?: string }) {
  const agents = useAgents().data ?? []
  const me = useOwner()
  const people = (usePeople().data ?? []).filter((person) => person.email !== me)
  const layer = useRef<HTMLDivElement>(null)
  const [text, setText] = useState('')
  useEffect(() => {
    const element = box.current
    if (!element) return
    const read = () => setText(element.value)
    const scroll = () => { if (layer.current) layer.current.scrollTop = element.scrollTop }
    read()
    element.addEventListener('input', read)
    element.addEventListener('scroll', scroll)
    return () => { element.removeEventListener('input', read); element.removeEventListener('scroll', scroll) }
  }, [box])
  const byName = new Map(people.map((person) => [person.name.toLowerCase(), person]))
  const parts = mentionParts({ text, typed: true, agents: agents.map((agent) => ({ id: agent.id, name: agent.name, discordUserId: null })), mentions: people.map((person) => ({ id: person.email, kind: 'person' as const, name: person.name })) })
  let at = 0
  const pieces = parts.map((part) => {
    const length = typeof part === 'string' ? part.length : part.chip.length
    const said = text.slice(at, at + length)
    at += length
    return { part, said }
  })
  return <div ref={layer} aria-hidden className={cn('pointer-events-none absolute inset-0 overflow-hidden break-words whitespace-pre-wrap text-ink [scrollbar-gutter:stable]', className)}>
    {pieces.map(({ part, said }, index) => {
      if (typeof part === 'string') return <span key={index}>{said}</span>
      const agent = part.agentId ? agents.find((each) => each.id === part.agentId) : undefined
      const person = agent ? undefined : byName.get(part.chip.slice(1).toLowerCase())
      return <span key={index} className="relative rounded-[5px] bg-tint shadow-[-1px_0_0_1px_var(--tint),4px_0_0_1px_var(--tint),0_-1.5px_0_1px_var(--tint),0_1.5px_0_1px_var(--tint)]">
        <span className="relative"><span className="invisible">@</span><span className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2">{agent ? <Face agent={agent} size={16} /> : person ? <PersonFace name={person.name} email={person.email} size={15} /> : null}</span></span>
        {said.slice(1)}
      </span>
    })}
    {text.endsWith('\n') && ' '}
  </div>
}
