import { AgentRecord, SUMMARY_MAX } from '@openhut/common/agents/agent.ts'
import { createHash } from 'node:crypto'
import { OLD_EGGHEAD_FACES_SHA256 } from '@openhut/common/agents/egghead-face.ts'
import { EGGHEAD, OLD_EGGHEAD_INSTRUCTIONS_SHA256 } from '@openhut/common/agents/profiles.ts'
import { db } from '../platform/db.ts'
import { emit, listen, log } from '../platform/events.ts'
import { messageOf } from '../platform/http-error.ts'
import { recordsService } from '../platform/records.ts'
import { HOME } from '../team/home.ts'
import { agentService, copiedSummaryOf } from './agent-service.ts'

const RETRY_MS = 30_000

export const seed = {
  start(): void {
    const run = () => void seed.run().catch((err: unknown) => log.warn({ event: 'agent.seed_failed', error: messageOf(err) }))
    listen(({ name }) => { if (name === 'setup.completed') run() })
    void seed.upgrade().catch((err: unknown) => log.warn({ event: 'agent.upgrade_failed', error: messageOf(err) })).finally(run)
    setInterval(run, RETRY_MS).unref()
  },

  upgrade: (): Promise<void> => upgrade(),

  async run(): Promise<void> {
    const owner = await db.selectFrom('person').select(['id', 'email', 'role']).where('role', '=', 'owner').where('removed_at', 'is', null).executeTakeFirst()
    if (!owner) return
    if (!(await recordsService.get({ collection: 'agent', workspace: HOME, id: EGGHEAD.id }))?.value) {
      await agentService.create({ actor: owner, id: EGGHEAD.id, name: EGGHEAD.name, instructions: EGGHEAD.instructions, face: EGGHEAD.face, summary: EGGHEAD.summary, profile: EGGHEAD.profile, featured: true, shared: true, early: true })
      log.info({ event: 'agent.seeded', agent: EGGHEAD.id })
    }
  },
}

async function upgrade(): Promise<void> {
  for (const held of await recordsService.list({ collection: 'agent', workspace: HOME })) {
    const raw = held.value as { summary?: unknown; instructions?: unknown; face?: unknown } | null
    const value = AgentRecord.safeParse(held.value).data
    if (!value || !raw) continue
    const copied = typeof raw.instructions === 'string' ? copiedSummaryOf(raw.instructions) : ''
    const uncopy = typeof raw.summary === 'string' && !!copied && (raw.summary === copied || raw.summary === copied.replace(/\s+/g, ' ').trim().slice(0, SUMMARY_MAX))
    const reface = typeof raw.face === 'string' && OLD_EGGHEAD_FACES_SHA256.includes(createHash('sha256').update(raw.face).digest('hex'))
    const reinstruct = typeof raw.instructions === 'string' && OLD_EGGHEAD_INSTRUCTIONS_SHA256.includes(createHash('sha256').update(raw.instructions).digest('hex'))
    const rename = held.id === EGGHEAD.id && value?.name === 'Chief of Staff'
    if (!uncopy && !reface && !reinstruct && !rename) continue
    const { summary, ...rest } = value
    const next = { ...rest, ...!uncopy && summary !== undefined && { summary }, ...reface && { face: EGGHEAD.face }, ...reinstruct && { instructions: EGGHEAD.instructions }, ...rename && { name: EGGHEAD.name } }
    await recordsService.put({ collection: 'agent', id: held.id, workspace: held.workspace, parent: held.parent, personal: !!held.personal, value: next })
    if (reface || reinstruct || rename) emit({ name: 'agent.updated', target: { type: 'agent', id: held.id, fields: [...reface ? ['face'] : [], ...reinstruct ? ['instructions'] : [], ...rename ? ['name'] : []] } })
  }
}
