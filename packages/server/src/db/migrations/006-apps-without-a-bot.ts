import { sql } from 'kysely'
import { db } from '../../server/platform/db.ts'
import type { Migration } from './index.ts'

export const appsWithoutABot: Migration = {
  id: '006-apps-without-a-bot',
  async run() {
    await sql`alter table artifact alter column agent_id drop not null, drop constraint if exists artifact_agent_id_fkey`.execute(db)
    await sql`update artifact set agent_id = null where agent_id not in (select id from agent)`.execute(db)
    await sql`alter table artifact add constraint artifact_agent_id_fkey foreign key (agent_id) references agent(id) on delete set null`.execute(db)
    await sql`alter table team_app alter column artifact drop not null`.execute(db)
    await sql`update team_app set owner = agent.owner_id from agent where agent.id = team_app.bot and team_app.owner is null`.execute(db)
    await sql`update team_app set bot = '' where bot not in (select id from agent)`.execute(db)
  },
}
