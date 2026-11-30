import * as z from 'zod/mini'

export const Addressed = z.object({ agentId: z.optional(z.string()), to: z.optional(z.array(z.string())) })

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

export function matching<T extends { name: string }>({ agents, query }: { agents: T[]; query: string }): T[] {
  const word = query.toLowerCase()
  const starts = (agent: T) => agent.name.toLowerCase().split(/\s+/).some((part) => part.startsWith(word))
  return agents.filter((agent) => agent.name.toLowerCase().includes(word)).sort((a, b) => Number(starts(b)) - Number(starts(a)))
}

export function withMentions({ text, agents }: { text: string; agents: { id: string; name: string }[] }): string {
  const byName = [...agents].sort((a, b) => b.name.length - a.name.length)
  if (!byName.length) return text
  const names = byName.map((agent) => agent.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  return text.replace(new RegExp(`(^|[\\s(])@(${names})(?![\\w-])`, 'g'), (_, gap: string, name: string) => {
    const agent = byName.find((each) => each.name === name)
    return agent ? `${gap}[@${name}](#@${agent.id})` : `${gap}@${name}`
  })
}
