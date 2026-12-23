import { FIRST_BOT } from '@openhut/common/bots/first-bot.ts'
import { db } from '../platform/db.ts'
import { listen, log } from '../platform/events.ts'
import { messageOf } from '../platform/http-error.ts'
import { HOME_ORG, orgScope } from '../platform/org-scope.ts'
import { newId } from '../platform/secrets.ts'
import { botService, firstBotMade, markFirstBot } from './bot-service.ts'
import { roster } from '../team/people.ts'

const RETRY_MS = 30_000
const OLD_SUMMARY = 'Answers for the team, asking the right bot.'

export const seed = {
  start(): void {
    const run = () => void orgScope.each(() => seed.run()).catch((err: unknown) => log.warn({ event: 'agent.seed_failed', error: messageOf(err) }))
    listen(({ name }) => { if (name === 'setup.completed') run() })
    run()
    setInterval(run, RETRY_MS).unref()
  },

  async run(): Promise<void> {
    if (await firstBotMade()) return
    if (await db.selectFrom('agent').select('id').executeTakeFirst()) {
      await db.updateTable('agent').set({ summary: 'Helps the team with anything.' }).where('profile', '=', 'egghead').where('summary', '=', OLD_SUMMARY).execute()
      await markFirstBot()
      return
    }
    const owner = await db.selectFrom(roster()).select(['id', 'email', 'role']).where('role', '=', 'owner').where('removed_at', 'is', null).executeTakeFirst()
    if (!owner) return
    const id = orgScope.current() === HOME_ORG ? FIRST_BOT.id : newId('ag')
    const made = await botService.create({ actor: owner, id, name: FIRST_BOT.name, face: FIRST_BOT.face, featured: true, shared: true, first: true })
    if (made.id === id) log.info({ event: 'agent.seeded', agent: id })
  },
}
