import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { db } from '../platform/db.ts'
import { listen, log } from '../platform/events.ts'
import { messageOf } from '../platform/http-error.ts'
import { HOME_ORG, orgScope } from '../platform/org-scope.ts'
import { newId } from '../platform/secrets.ts'
import { agentService } from './agent-service.ts'
import { roster } from '../team/people.ts'

const SEEDED = 'egghead_seeded'
const RETRY_MS = 30_000

export const seed = {
  start(): void {
    const run = () => void orgScope.each(() => seed.run()).catch((err: unknown) => log.warn({ event: 'agent.seed_failed', error: messageOf(err) }))
    listen(({ name }) => { if (name === 'setup.completed') run() })
    run()
    setInterval(run, RETRY_MS).unref()
  },

  async run(): Promise<void> {
    if (await db.selectFrom('setting').select('name').where('name', '=', SEEDED).executeTakeFirst()) return
    const owner = await db.selectFrom(roster()).select(['id', 'email', 'role']).where('role', '=', 'owner').where('removed_at', 'is', null).executeTakeFirst()
    if (!owner) return
    const id = orgScope.current() === HOME_ORG ? EGGHEAD.id : newId('ag')
    if (!(await db.selectFrom('agent').select('id').where('id', '=', id).executeTakeFirst())) {
      await agentService.create({ actor: owner, id, name: EGGHEAD.name, instructions: EGGHEAD.instructions, face: EGGHEAD.face, summary: EGGHEAD.summary, profile: EGGHEAD.profile, featured: true, shared: true, early: true })
      log.info({ event: 'agent.seeded', agent: id })
    }
    await db.insertInto('setting').values({ name: SEEDED, value: new Date().toISOString() }).onConflict((conflict) => conflict.column('name').doNothing()).execute()
  },
}
