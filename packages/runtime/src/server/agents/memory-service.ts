import { sql } from 'kysely'
import { Memory, MEMORY_FULL, MEMORY_LIMIT, memoryLength, type UpdateMemory } from '@openhut/common/agents/memory.ts'
import { db } from '../platform/db.ts'
import { emit } from '../platform/events.ts'
import { HttpError } from '../platform/http-error.ts'
import type { Caller } from '../team/identity.ts'
import { agentService, mayEdit } from './agent-service.ts'

export type MemoryChange = { action: 'add' | 'replace' | 'remove'; text?: string; oldText?: string }

export const memoryService = {
  async get({ actor, agentId }: { actor: Caller; agentId: string }): Promise<Memory> {
    await agentService.requireVisible({ actor, id: agentId })
    return memoryOf({ agentId, entries: await memoryService.entries(agentId) })
  },

  async update({ actor, agentId, patch }: { actor: Caller; agentId: string; patch: UpdateMemory }): Promise<Memory> {
    const facts = await agentService.find({ id: agentId })
    if (!mayEdit({ facts, actor })) throw new HttpError(403, `Only ${facts.owner} or an admin can change ${facts.value.name}'s memory.`)
    const entries = patch.entries.map((entry) => entry.trim())
    if (entries.some((entry) => !entry)) throw new HttpError(400, 'Each line needs some text. Type something, or remove it.', { param: 'entries' })
    const over = memoryLength(entries) - MEMORY_LIMIT
    if (over > 0) throw new HttpError(400, `That's ${over.toLocaleString('en')} characters over the ${MEMORY_LIMIT.toLocaleString('en')} limit. Shorten or remove a line.`, { param: 'entries' })
    await save({ agentId, entries })
    emit({ name: 'memory.updated', actor, target: { type: 'memory', id: agentId, entries: entries.length } })
    return memoryOf({ agentId, entries })
  },

  async entries(agentId: string): Promise<string[]> {
    const row = await db.selectFrom('memory').select('entries').where('agent_id', '=', agentId).executeTakeFirst()
    return row?.entries ?? []
  },

  async change({ agentId, change }: { agentId: string; change: MemoryChange }): Promise<string> {
    const entries = await memoryService.entries(agentId)
    const text = change.text?.trim() ?? ''
    const old = change.oldText?.trim() ?? ''
    const at = old ? entries.findIndex((entry) => entry.includes(old)) : -1
    if (change.action !== 'add' && at < 0) return `No line in your memory contains "${old}". Your memory:\n${listed(entries)}`
    if (change.action !== 'remove' && !text) return 'Send the text to remember.'
    if (change.action === 'add' && entries.some((entry) => same(entry, text))) return `That's already saved. Your memory:\n${listed(entries)}`
    const next = change.action === 'add' ? [...entries, text] : entries.flatMap((entry, i) => i !== at ? [entry] : change.action === 'replace' ? [text] : [])
    const over = memoryLength(next) - MEMORY_LIMIT
    if (over > 0) return `That is ${over} characters over your ${MEMORY_LIMIT} character memory. Merge related lines into one with replace, and remove stale or one-task lines, then try again. Your memory:\n${listed(entries)}`
    await save({ agentId, entries: next })
    emit({ name: 'memory.updated', target: { type: 'memory', id: agentId, entries: next.length } })
    return [`Saved. Your memory (${memoryLength(next)} of ${MEMORY_LIMIT} characters):\n${listed(next)}`, fullNote(next)].filter(Boolean).join('\n')
  },
}

async function save({ agentId, entries }: { agentId: string; entries: string[] }): Promise<void> {
  await db.insertInto('memory').values({ agent_id: agentId, entries })
    .onConflict((conflict) => conflict.column('agent_id').doUpdateSet({ entries, updated_at: sql`now()` })).execute()
}

export function fullNote(entries: string[]): string {
  const used = memoryLength(entries) / MEMORY_LIMIT
  return used > MEMORY_FULL ? `Your memory is ${Math.round(used * 100)}% full: before adding, merge or drop lines.` : ''
}

const same = (a: string, b: string): boolean => a.replace(/\s+/g, ' ').toLowerCase() === b.replace(/\s+/g, ' ').toLowerCase()

function listed(entries: string[]): string {
  return entries.length ? entries.map((entry) => `- ${entry}`).join('\n') : '(empty)'
}

function memoryOf({ agentId, entries }: { agentId: string; entries: string[] }): Memory {
  return { id: agentId, object: 'memory', agentId, entries, used: memoryLength(entries), limit: MEMORY_LIMIT }
}
