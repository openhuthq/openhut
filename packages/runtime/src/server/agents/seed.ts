import { AgentRecord, SUMMARY_MAX } from '@openhut/common/agents/agent.ts'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { db } from '../platform/db.ts'
import { listen, log } from '../platform/events.ts'
import { messageOf } from '../platform/http-error.ts'
import { recordsService } from '../platform/records.ts'
import { HOME } from '../team/home.ts'
import { agentService, copiedSummaryOf } from './agent-service.ts'

const SEEDED = 'egghead_seeded'
const RETRY_MS = 30_000

export const seed = {
  start(): void {
    const run = () => void seed.run().catch((err: unknown) => log.warn({ event: 'agent.seed_failed', error: messageOf(err) }))
    listen(({ name }) => { if (name === 'setup.completed') run() })
    void seed.uncopy().catch((err: unknown) => log.warn({ event: 'agent.summaries_failed', error: messageOf(err) })).finally(run)
    setInterval(run, RETRY_MS).unref()
  },

  uncopy: (): Promise<void> => uncopy(),

  async run(): Promise<void> {
    if (await db.selectFrom('install_setting').select('name').where('name', '=', SEEDED).executeTakeFirst()) return
    const owner = await db.selectFrom('person').select(['id', 'email', 'role']).where('role', '=', 'owner').where('removed_at', 'is', null).executeTakeFirst()
    if (!owner) return
    if (!(await recordsService.get({ collection: 'agent', workspace: HOME, id: EGGHEAD.id }))) {
      await agentService.create({ actor: owner, id: EGGHEAD.id, name: EGGHEAD.name, instructions: EGGHEAD.instructions, face: EGGHEAD.face, summary: EGGHEAD.summary, profile: EGGHEAD.profile, featured: true, shared: true })
      await agentService.update({ actor: owner, id: EGGHEAD.id, patch: { wanted: 'running' } })
      log.info({ event: 'agent.seeded', agent: EGGHEAD.id })
    }
    await db.insertInto('install_setting').values({ name: SEEDED, value: new Date().toISOString() }).onConflict((conflict) => conflict.column('name').doNothing()).execute()
  },
}

async function uncopy(): Promise<void> {
  for (const held of await recordsService.list({ collection: 'agent', workspace: HOME })) {
    const raw = held.value as { summary?: unknown; instructions?: unknown } | null
    const value = AgentRecord.safeParse(held.value).data
    if (!value || typeof raw?.summary !== 'string' || typeof raw.instructions !== 'string') continue
    const copied = copiedSummaryOf(raw.instructions)
    if (!copied || (raw.summary !== copied && raw.summary !== copied.replace(/\s+/g, ' ').trim().slice(0, SUMMARY_MAX))) continue
    const { summary: _, ...rest } = value
    await recordsService.put({ collection: 'agent', id: held.id, workspace: held.workspace, parent: held.parent, personal: !!held.personal, value: rest })
  }
}
