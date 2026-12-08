import { sql } from 'kysely'
import { Memory, MemoryRecord, MEMORY_DELIMITER, MEMORY_LIMITS, memoryLength, type MemoryBlock, type MemoryTarget, type UpdateMemory } from '@openhut/common/agents/memory.ts'
import { agent } from '../../core/agent.ts'
import { db } from '../platform/db.ts'
import { emit, log } from '../platform/events.ts'
import { HttpError, messageOf } from '../platform/http-error.ts'
import type { Caller } from '../team/identity.ts'
import { agentService, mayEdit } from './agent-service.ts'

const TARGETS: MemoryTarget[] = ['notes', 'people']
const LABEL: Record<MemoryTarget, string> = { notes: 'Notes', people: 'What it knows about people' }
const FILE: Record<MemoryTarget, string> = { notes: 'MEMORY', people: 'USER' }
const BARE_DELIMITER = /(^|\n)§(\n|$)/
const SYNC_MS = 5_000

type Row = { target: MemoryTarget; body: string | null; edited: boolean }

export const memoryService = {
  async get({ actor, agentId }: { actor: Caller; agentId: string }): Promise<Memory> {
    await agentService.requireVisible({ actor, id: agentId })
    await Promise.race([memoryService.sync(agentId), new Promise((resolve) => setTimeout(resolve, SYNC_MS).unref())])
    return memoryOf({ agentId, raw: await saved(agentId) })
  },

  async update({ actor, agentId, patch }: { actor: Caller; agentId: string; patch: UpdateMemory }): Promise<Memory> {
    const facts = await agentService.find({ id: agentId })
    if (!mayEdit({ facts, actor })) throw new HttpError(403, `Only ${facts.owner} or an admin can change ${facts.value.name}'s memory.`)
    await Promise.race([memoryService.sync(agentId), new Promise((resolve) => setTimeout(resolve, SYNC_MS).unref())])
    const raw = await saved(agentId)
    const current = memoryOf({ agentId, raw })
    const next: MemoryRecord = { ...raw }
    for (const target of TARGETS) {
      const entries = patch[target]?.map((entry) => entry.trim())
      if (!entries) continue
      if (!current[target].saved) throw new HttpError(409, `The agent hasn't saved anything to ${LABEL[target].toLowerCase()} yet. It can be edited here once it has.`)
      if (entries.some((entry) => !entry || BARE_DELIMITER.test(entry))) throw new HttpError(400, 'Each entry needs some text. Type something, or remove it.', { param: target })
      const over = memoryLength(entries) - MEMORY_LIMITS[target]
      if (over > 0) throw new HttpError(400, `${LABEL[target]} are ${over.toLocaleString('en')} characters over the ${MEMORY_LIMITS[target].toLocaleString('en')} limit. Shorten or remove an entry.`, { param: target })
      next[target] = entries.join(MEMORY_DELIMITER)
      emit({ name: 'memory.updated', actor, target: { type: 'memory', id: agentId, file: target, entries: entries.length } })
    }
    for (const target of TARGETS) if (patch[target]) await put({ agentId, target, body: next[target], edited: true })
    await memoryService.push(agentId)
    return memoryOf({ agentId, raw: next })
  },

  async sync(agentId: string): Promise<void> {
    const rows = await rowsOf(agentId)
    for (const target of TARGETS) {
      const row = rows.find((each) => each.target === target)
      if (row?.edited) continue
      const read = await agent.content.read(agentId, { kind: 'memory', name: FILE[target] }).then((body) => ({ body: body?.toString('utf8') ?? null }), (err: unknown) => {
        log.info({ event: 'memory.sync_skipped', agent: agentId, error: messageOf(err) })
        return undefined
      })
      if (!read) return
      if (!row || row.body !== read.body) await put({ agentId, target, body: read.body, edited: false })
    }
    await memoryService.push(agentId)
  },

  async push(agentId: string): Promise<void> {
    for (const row of (await rowsOf(agentId)).filter((each) => each.edited && each.body !== null)) {
      try {
        await agent.content.write({ id: agentId, ref: { kind: 'memory', name: FILE[row.target] }, body: row.body ?? '', create: true })
        await db.updateTable('agent_memory').set({ edited: false }).where('agent_id', '=', agentId).where('target', '=', row.target).where('body', '=', row.body).execute()
      } catch (err) {
        log.info({ event: 'memory.push_waits', agent: agentId, error: messageOf(err) })
        return
      }
    }
  },
}

async function put({ agentId, target, body, edited }: { agentId: string; target: MemoryTarget; body: string | null; edited: boolean }): Promise<void> {
  await db.insertInto('agent_memory').values({ agent_id: agentId, target, body, edited })
    .onConflict((conflict) => conflict.columns(['agent_id', 'target']).doUpdateSet({ body, edited, updated_at: sql`now()` })).execute()
}

const rowsOf = (agentId: string): Promise<Row[]> => db.selectFrom('agent_memory').select(['target', 'body', 'edited']).where('agent_id', '=', agentId).execute() as Promise<Row[]>

async function saved(agentId: string): Promise<MemoryRecord> {
  const rows = await rowsOf(agentId)
  const bodyOf = (target: MemoryTarget) => rows.find((row) => row.target === target)?.body ?? null
  return { notes: bodyOf('notes'), people: bodyOf('people') }
}

function memoryOf({ agentId, raw }: { agentId: string; raw: MemoryRecord }): Memory {
  return { id: agentId, object: 'memory', agentId, notes: blockOf({ target: 'notes', raw: raw.notes }), people: blockOf({ target: 'people', raw: raw.people }) }
}

function blockOf({ target, raw }: { target: MemoryTarget; raw: string | null }): MemoryBlock {
  const entries = (raw ?? '').split(MEMORY_DELIMITER).map((entry) => entry.trim()).filter(Boolean)
  return { entries, used: memoryLength(entries), limit: MEMORY_LIMITS[target], saved: raw !== null }
}
