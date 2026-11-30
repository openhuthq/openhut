import { AgentRecord } from '@openhut/common/agents/agent.ts'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { db } from '../platform/db.ts'
import { listen, log } from '../platform/events.ts'
import { messageOf } from '../platform/http-error.ts'
import { recordsService } from '../platform/records.ts'
import { HOME } from '../team/home.ts'
import { agentService, summaryOf } from './agent-service.ts'

const SEEDED = 'egghead_seeded'
const RETRY_MS = 30_000

export const seed = {
  start(): void {
    const run = () => void seed.run().catch((err: unknown) => log.warn({ event: 'agent.seed_failed', error: messageOf(err) }))
    listen(({ name }) => { if (name === 'setup.completed') run() })
    void summaries().catch((err: unknown) => log.warn({ event: 'agent.summaries_failed', error: messageOf(err) })).finally(run)
    setInterval(run, RETRY_MS).unref()
  },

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

async function summaries(): Promise<void> {
  for (const held of await recordsService.list({ collection: 'agent', workspace: HOME })) {
    const value = AgentRecord.safeParse(held.value).data
    if (!value || value.summary !== undefined) continue
    await recordsService.put({ collection: 'agent', id: held.id, workspace: held.workspace, parent: held.parent, personal: !!held.personal, value: { ...value, summary: summaryOf(value.instructions) } })
  }
}
