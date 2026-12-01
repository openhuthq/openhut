import * as z from 'zod/mini'
import { MessageMention } from '@openhut/common/threads/thread.ts'

export const Addressed = z.object({ agentId: z.optional(z.string()), to: z.optional(z.array(z.string())), mentions: z.optional(z.array(MessageMention)) })

type Said = { role: string; metadata?: unknown }

export type Joined = { before: string[]; after: string[] }

export function joinsOf({ messages, lead }: { messages: Said[]; lead: string }): Joined[] {
  const seen = new Set([lead])
  const fresh = (ids: string[]) => ids.filter((id) => !seen.has(id) && seen.add(id))
  return messages.map((message) => {
    const meta = z.safeParse(Addressed, message.metadata).data
    const before = message.role === 'assistant' && meta?.agentId ? fresh([meta.agentId]) : []
    return { before, after: fresh(meta?.to ?? []) }
  })
}

export function mentionAt({ text, caret }: { text: string; caret: number }): { query: string; start: number } | null {
  const match = /(^|\s)@([^\s@]{0,40})$/.exec(text.slice(0, caret))
  return match ? { query: match[2], start: caret - match[2].length - 1 } : null
}

export function mentionBefore({ text, caret, names }: { text: string; caret: number; names: string[] }): number | null {
  const before = text.slice(0, caret)
  for (const name of [...names].sort((a, b) => b.length - a.length)) {
    const tag = `@${name}`
    const start = before.endsWith(`${tag} `) ? caret - tag.length - 1 : before.endsWith(tag) ? caret - tag.length : -1
    if (name && start >= 0 && (start === 0 || /\s/.test(before[start - 1]))) return start
  }
  return null
}

export function matching<T extends { name: string }>({ agents, query }: { agents: T[]; query: string }): T[] {
  const word = query.toLowerCase()
  const starts = (agent: T) => agent.name.toLowerCase().split(/\s+/).some((part) => part.startsWith(word))
  return agents.filter((agent) => agent.name.toLowerCase().includes(word)).sort((a, b) => Number(starts(b)) - Number(starts(a)))
}

export type Mentionable = { id: string; name: string; discordUserId: string | null }

export type Part = string | { chip: string; agentId?: string }

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function mentionParts({ text, agents, mentions = [] }: { text: string; agents: Mentionable[]; mentions?: MessageMention[] }): Part[] {
  const said = new Map(mentions.map((mention) => [mention.id, mention]))
  const known = [...new Set([...agents.map((agent) => agent.name), ...mentions.flatMap((mention) => mention.kind === 'person' || mention.kind === 'agent' ? [mention.name] : [])])].filter(Boolean).sort((a, b) => b.length - a.length)
  const byDiscord = new Map(agents.flatMap((agent) => agent.discordUserId ? [[agent.discordUserId, agent.name] as const] : []))
  const byName = new Map(agents.map((agent) => [agent.name.toLowerCase(), agent.id]))
  const canonical = new Map(known.map((name) => [name.toLowerCase(), name]))
  const tags = known.map((name) => `@${escaped(name)}`)
  const pattern = new RegExp(`<@!?(\\d+)>|<@&(\\d+)>|<#(\\d+)>${tags.length ? `|(?<![\\p{L}\\p{N}_.])(${tags.join('|')})(?![\\p{L}\\p{N}_])` : ''}`, 'giu')
  const parts: Part[] = []
  let at = 0
  for (const match of text.matchAll(pattern)) {
    if (match.index > at) parts.push(text.slice(at, match.index))
    const [, user, role, channel, tag] = match
    const chip = tag ? `@${canonical.get(tag.slice(1).toLowerCase()) ?? tag.slice(1)}`
      : user ? `@${byDiscord.get(user) ?? said.get(user)?.name ?? 'someone'}`
      : role ? `@${said.get(role)?.name ?? 'role'}`
      : `#${said.get(channel)?.name ?? 'channel'}`
    const agentId = chip.startsWith('@') ? byName.get(chip.slice(1).toLowerCase()) : undefined
    parts.push(agentId ? { chip, agentId } : { chip })
    at = match.index + match[0].length
  }
  if (at < text.length) parts.push(text.slice(at))
  return parts
}

export function withMentions({ text, agents, mentions }: { text: string; agents: Mentionable[]; mentions?: MessageMention[] }): string {
  return mentionParts({ text, agents, mentions }).map((part) => typeof part === 'string' ? part : `[${part.chip}](#@${part.agentId ?? ''})`).join('')
}

export function taggedAgents({ text, agents }: { text: string; agents: Mentionable[] }): string[] {
  return [...new Set(mentionParts({ text, agents }).flatMap((part) => typeof part === 'string' || !part.agentId ? [] : [part.agentId]))]
}
