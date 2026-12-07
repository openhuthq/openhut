import { AgentRecord, SUMMARY_MAX } from '@openhut/common/agents/agent.ts'
import { createHash } from 'node:crypto'
import { OLD_EGGHEAD_FACES_SHA256 } from '@openhut/common/agents/egghead-face.ts'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { db } from '../platform/db.ts'
import { emit, listen, log } from '../platform/events.ts'
import { messageOf } from '../platform/http-error.ts'
import { recordsService } from '../platform/records.ts'
import { HOME_ORG, orgScope } from '../platform/org-scope.ts'
import { newId } from '../platform/secrets.ts'
import { agentService, copiedSummaryOf } from './agent-service.ts'
import { roster } from '../team/people.ts'

const SEEDED = 'egghead_seeded'
const RETRY_MS = 30_000

export const seed = {
  start(): void {
    const run = () => void orgScope.each(() => seed.run()).catch((err: unknown) => log.warn({ event: 'agent.seed_failed', error: messageOf(err) }))
    listen(({ name }) => { if (name === 'setup.completed') run() })
    void orgScope.each(() => seed.upgrade()).catch((err: unknown) => log.warn({ event: 'agent.upgrade_failed', error: messageOf(err) })).finally(run)
    setInterval(run, RETRY_MS).unref()
  },

  upgrade: (): Promise<void> => upgrade(),

  async run(): Promise<void> {
    if (await db.selectFrom('setting').select('name').where('name', '=', SEEDED).executeTakeFirst()) return
    const owner = await db.selectFrom(roster()).select(['id', 'email', 'role']).where('role', '=', 'owner').where('removed_at', 'is', null).executeTakeFirst()
    if (!owner) return
    const id = orgScope.current() === HOME_ORG ? EGGHEAD.id : newId('ag')
    if (!(await recordsService.get({ collection: 'agent', id }))) {
      await agentService.create({ actor: owner, id, name: EGGHEAD.name, instructions: EGGHEAD.instructions, face: EGGHEAD.face, summary: EGGHEAD.summary, profile: EGGHEAD.profile, featured: true, shared: true, early: true })
      log.info({ event: 'agent.seeded', agent: id })
    }
    await db.insertInto('setting').values({ name: SEEDED, value: new Date().toISOString() }).onConflict((conflict) => conflict.column('name').doNothing()).execute()
  },
}

async function upgrade(): Promise<void> {
  for (const held of await recordsService.list({ collection: 'agent' })) {
    const raw = held.value as { summary?: unknown; instructions?: unknown; face?: unknown } | null
    const value = AgentRecord.safeParse(held.value).data
    if (!value || !raw) continue
    const copied = typeof raw.instructions === 'string' ? copiedSummaryOf(raw.instructions) : ''
    const uncopy = typeof raw.summary === 'string' && !!copied && (raw.summary === copied || raw.summary === copied.replace(/\s+/g, ' ').trim().slice(0, SUMMARY_MAX))
    const reface = typeof raw.face === 'string' && OLD_EGGHEAD_FACES_SHA256.includes(createHash('sha256').update(raw.face).digest('hex'))
    if (!uncopy && !reface) continue
    const { summary, ...rest } = value
    const next = { ...rest, ...!uncopy && summary !== undefined && { summary }, ...reface && { face: EGGHEAD.face } }
    await recordsService.put({ collection: 'agent', id: held.id, parent: held.parent, personal: !!held.personal, value: next })
    if (reface) emit({ name: 'agent.updated', target: { type: 'agent', id: held.id, fields: ['face'] } })
  }
}
