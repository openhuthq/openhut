import { sql } from 'kysely'
import { sleep } from '../agents/sleep.ts'
import { agent } from '../../core/agent.ts'
import type { ContentRef } from '../../core/agent.ts'
import { db } from '../platform/db.ts'
import { log } from '../platform/events.ts'
import { HttpError, messageOf } from '../platform/http-error.ts'

const MAX_COPIES = 100
const MAX_NAME_BYTES = 255

export const chatFiles = {
  async save({ agentId, name, mediaType, body }: { agentId: string; name: string; mediaType: string; body: Buffer }): Promise<string> {
    const taken = new Set((await db.selectFrom('chat_file').select('name').where('agent_id', '=', agentId).execute()).map((row) => row.name))
    for (const free of Array.from({ length: MAX_COPIES }, (_, i) => (i === 0 ? name : numbered({ name, copy: i + 1 }))).filter((each) => !taken.has(each))) {
      const made = await db.insertInto('chat_file').values({ agent_id: agentId, name: free, media_type: mediaType, body })
        .onConflict((conflict) => conflict.columns(['agent_id', 'name']).doNothing()).returning('name').executeTakeFirst()
      if (!made) continue
      await chatFiles.stage(agentId)
      return free
    }
    throw new HttpError(409, `There are already ${MAX_COPIES} files called ${name} in this chat. Rename the file and try again.`)
  },

  async read({ agentId, ref, wake = false }: { agentId: string; ref: ContentRef; wake?: boolean }): Promise<Buffer | null> {
    const name = uploadOf(ref)
    const row = name ? await db.selectFrom('chat_file').select('body').where('agent_id', '=', agentId).where('name', '=', name).executeTakeFirst() : undefined
    if (row) return Buffer.from(row.body)
    if (wake) await sleep.awake(agentId).catch(() => undefined)
    return agent.content.read(agentId, ref)
  },

  async sizes({ agentId, names }: { agentId: string; names: string[] }): Promise<Map<string, number>> {
    if (!names.length) return new Map()
    const rows = await db.selectFrom('chat_file').select(['name', sql<number>`octet_length(body)`.as('size')]).where('agent_id', '=', agentId).where('name', 'in', names).execute()
    return new Map(rows.map((row) => [row.name, Number(row.size)]))
  },

  async remove({ agentId, names }: { agentId: string; names: string[] }): Promise<string[]> {
    if (!names.length) return []
    const gone = await db.deleteFrom('chat_file').where('agent_id', '=', agentId).where('name', 'in', names).returning('name').execute()
    const inHome = await agent.content.remove(agentId, names.map((name) => ({ kind: 'upload', name })))
      .catch((err: unknown) => { log.warn({ event: 'thread.uploads_kept', agent: agentId, error: messageOf(err) }); return [] })
    return [...new Set([...gone.map((row) => row.name), ...inHome.map((ref) => ref.name)])]
  },

  async stage(agentId: string): Promise<void> {
    const waiting = await db.selectFrom('chat_file').select(['name', 'body']).where('agent_id', '=', agentId).where('staged', '=', false).orderBy('created_at').execute()
    for (const row of waiting) {
      try {
        await agent.content.write({ id: agentId, ref: { kind: 'upload', name: row.name }, body: Buffer.from(row.body) })
        await db.updateTable('chat_file').set({ staged: true }).where('agent_id', '=', agentId).where('name', '=', row.name).execute()
      } catch (err) {
        log.info({ event: 'thread.upload_waits', agent: agentId, name: row.name, error: messageOf(err) })
        return
      }
    }
  },
}

function uploadOf(ref: ContentRef): string | undefined {
  if (ref.kind === 'upload') return ref.name
  const parts = ref.kind === 'file' ? ref.name.split('/') : []
  return parts.length === 2 && parts[0] === 'uploads' ? parts[1] : undefined
}

function numbered({ name, copy }: { name: string; copy: number }): string {
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot) : ''
  const stem = Array.from(dot > 0 ? name.slice(0, dot) : name)
  while (stem.length > 1 && Buffer.byteLength(`${stem.join('')}-${copy}${ext}`) > MAX_NAME_BYTES) stem.pop()
  return `${stem.join('')}-${copy}${ext}`
}
