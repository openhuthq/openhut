import type { Caller } from '../team/identity.ts'
import { db } from '../platform/db.ts'
import { HttpError } from '../platform/http-error.ts'
import { sha } from '../platform/secrets.ts'
import { history, list, search, type Source } from './store.ts'
import { planner, recall, remember, type Planner } from './knowledge.ts'

export function memory(actor: Source, plan: Planner) {
  return {
    recall,
    remember: (change: string, reference?: string) => remember(actor, change, plan, reference),
  }
}
export { planner, recall }

async function archive(actor: Caller) {
  return db.selectFrom('memory').innerJoin('agent','agent.id','memory.agent_id')
    .select(['agent.id','agent.name','memory.entries']).where('agent.owner_id','=',actor.id).execute()
}

export const settingsMemory = {
  list, history, archive,
  search: async (q: string) => search(q),
  async import(actor: Caller, id: string, entry: string) {
    const bot = (await archive(actor)).find((item) => item.id === id)
    if (!bot?.entries.includes(entry)) throw new HttpError(404, 'That note is not available.')
    const source = { id: bot.id, author: bot.name, source: 'Selected legacy note', event: sha(JSON.stringify([id,entry])) }
    return memory(source, planner(id)).remember(entry)
  },
}
