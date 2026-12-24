import { useEffect, useRef, useState, type RefObject } from 'react'
import { useBots } from '@/db/bots'
import { useOwner, usePeople } from '@/db/people'
import { botPath } from '@/config/paths'
import { Face } from '@/components/bot-face'
import { PersonFace } from '@/components/person-face'
import { mentionParts, ROOM_AFTER, ROOM_BEFORE } from '@/features/threads/members'
import { cn } from '@/lib/utils'

export function MentionLayer({ box, className }: { box: RefObject<HTMLTextAreaElement | null>; className?: string }) {
  const bots = useBots().data ?? []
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
  const parts = mentionParts({ text, typed: true, bots: bots.map((bot) => ({ id: bot.id, name: bot.name, discordUserId: null })), mentions: people.map((person) => ({ id: person.email, kind: 'person' as const, name: person.name })) })
  let at = 0
  const pieces = parts.map((part) => {
    const length = typeof part === 'string' ? part.length : part.chip.length
    const said = text.slice(at, at + length)
    at += length
    return { part, said }
  })
  return <div ref={layer} aria-hidden className={cn('pointer-events-none absolute inset-0 overflow-hidden break-words whitespace-pre-wrap text-ink [scrollbar-gutter:stable]', className)}>
    {pieces.map(({ part, said }, index) => {
      if (typeof part !== 'string') return <Mention key={index} text={said} botId={part.agentId} before={pieces[index - 1]?.said.endsWith(ROOM_BEFORE)} after={pieces[index + 1]?.said.startsWith(ROOM_AFTER)} />
      const start = typeof pieces[index - 1]?.part !== 'string' && index > 0 && said.startsWith(ROOM_AFTER) ? ROOM_AFTER.length : 0
      const end = typeof pieces[index + 1]?.part === 'object' && said.endsWith(ROOM_BEFORE) ? said.length - ROOM_BEFORE.length : said.length
      return <span key={index}>{said.slice(start, end)}</span>
    })}
    {text.endsWith('\n') && ' '}
  </div>
}

function Mention({ text, botId, before, after }: { text: string; botId?: string; before?: boolean; after?: boolean }) {
  const bot = useBots().data?.find((each) => each.id === botId)
  const person = usePeople().data?.find((each) => !bot && each.name.toLowerCase() === text.slice(1).toLowerCase())
  const face = before && (bot ? <Face bot={bot} size={18} snug /> : person && <PersonFace name={person.name} email={person.email} size={18} />)
  return <span className="relative whitespace-nowrap">
    <span aria-hidden className={cn('absolute -inset-y-[3px] rounded-[7px] bg-[color-mix(in_oklch,var(--ink)_9%,transparent)]', before ? 'left-[3px]' : '-left-[3px]', after ? 'right-[3px]' : '-right-[3px]')} />
    <span className="relative">{before && ROOM_BEFORE}{face ? <><span className="invisible">@</span><span className="absolute top-1/2 left-[9px] flex -translate-y-1/2">{face}</span></> : '@'}</span>
    <span className="relative">{text.slice(1)}</span>{after && ROOM_AFTER}
  </span>
}

export function MentionChip({ text, botId }: { text: string; botId?: string }) {
  const bot = useBots().data?.find((each) => each.id === botId)
  const person = usePeople().data?.find((each) => !bot && each.name.toLowerCase() === text.slice(1).toLowerCase())
  const face = bot ? <Face bot={bot} size={16} snug /> : person && <PersonFace name={person.name} email={person.email} size={16} />
  const body = <>{face && <span className="flex shrink-0 self-center">{face}</span>}{face ? text.slice(1) : text}</>
  const className = 'inline-flex max-w-full items-baseline gap-1 rounded-md bg-current/10 px-1.5 font-medium whitespace-nowrap transition-colors'
  return botId ? <a data-chip href={botPath({ botId })} className={cn(className, 'hover:bg-current/16')}>{body}</a> : <span data-chip className={className}>{body}</span>
}
