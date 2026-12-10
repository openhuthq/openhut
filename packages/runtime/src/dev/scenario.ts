import type { ChatMessage } from '@openhut/common/threads/thread.ts'
import { acme } from '@openhut/scenario/acme.ts'
import { timeOf, type World, type WorldThread } from '@openhut/scenario/world.ts'
import { asks } from '../core/asks.ts'
import { progressService } from '../plugins/progress/service.ts'
import { agentService } from '../server/agents/agent-service.ts'
import { seed } from '../server/agents/seed.ts'
import { db } from '../server/platform/db.ts'
import { log } from '../server/platform/events.ts'
import { HttpError } from '../server/platform/http-error.ts'
import { orgScope } from '../server/platform/org-scope.ts'
import { newId } from '../server/platform/secrets.ts'
import { memberOf, type Caller } from '../server/team/identity.ts'
import { threadService } from '../server/threads/thread-service.ts'

const WORLDS: Record<string, World> = { acme }

export const scenario = {
  async load(name: string): Promise<void> {
    const world = WORLDS[name]
    if (!world) return log.warn({ event: 'scenario.unknown', name, known: Object.keys(WORLDS) })
    await orgScope.each(() => loadWorld({ name, world }))
  },
}

async function loadWorld({ name, world }: { name: string; world: World }): Promise<void> {
  const first = world.agents[0]
  if (first && await db.selectFrom('agent').select('id').where('name', '=', first.name).executeTakeFirst()) return log.info({ event: 'scenario.kept', name })
  const now = Date.now()
  const owner = await addPeople(world)
  await seed.run()
  const ids: Record<string, string> = {}
  for (const each of world.agents) {
    const agent = await agentService.create({ actor: owner, name: each.name, instructions: each.instructions, model: each.model, summary: each.summary, shared: true })
    await agentService.update({ actor: owner, id: agent.id, patch: { wanted: each.running ? 'running' : 'stopped' } })
    ids[each.key] = agent.id
  }
  for (const thread of world.threads) await addThread({ thread, ids, now })
  log.info({ event: 'scenario.loaded', name, agents: world.agents.length, threads: world.threads.length })
}

async function addPeople(world: World): Promise<Caller> {
  let owner: Caller | undefined
  for (const person of world.people) {
    const account = await db.insertInto('account').values({ id: newId('acc'), email: person.email, name: person.name })
      .onConflict((oc) => oc.column('email').doUpdateSet({ name: person.name })).returning('id').executeTakeFirstOrThrow()
    const held = await db.selectFrom('member').select('id').where('account_id', '=', account.id).executeTakeFirst()
    const taken = person.role === 'owner' && await db.selectFrom('member').select('account_id').where('role', '=', 'owner').executeTakeFirst()
    if (taken) await db.updateTable('account').set({ email: person.email, name: person.name }).where('id', '=', taken.account_id).execute()
    else if (!held) await db.insertInto('member').values({ id: newId('usr'), account_id: account.id, role: person.role }).execute()
    if (person.role === 'owner') owner = await memberOf(taken ? taken.account_id : account.id)
  }
  if (!owner) throw new HttpError(500, 'A world needs an owner.')
  return owner
}

async function addThread({ thread, ids, now }: { thread: WorldThread; ids: Record<string, string>; now: number }): Promise<void> {
  const agentId = ids[thread.agent]!
  const threadId = thread.key === 'main' ? agentId : await threadService.open({ agentId, key: `scenario:${thread.key}`, title: thread.title ?? thread.key, origin: { platform: thread.origin ?? 'app', label: thread.label ?? 'OpenHut' } })
  let asked: string | undefined
  const messages: ChatMessage[] = thread.said.map((said, index) => {
    const id = threadService.inboundId({ threadId, at: new Date(timeOf({ at: said.at, now }) + index), ref: `scenario${index}` })
    const by = ids[said.from]
    if (!by) {
      asked = id
      return { id, role: 'user', parts: [{ type: 'text', text: said.text }], metadata: { author: said.from, to: [agentId] } }
    }
    return { id, role: 'assistant', parts: [...said.parts ?? [], { type: 'text', text: said.text }], metadata: { ...by !== agentId && { agentId: by }, ...asked && { answered: asked } } }
  })
  await threadService.add({ threadId, messages })
  const origin = { platform: 'api_server', chat_id: threadId }
  if (thread.card) await asks.create({ agentId, kind: 'send_card', input: thread.card, description: 'Needs your answer before it can go on.', origin })
  if (!thread.work) return
  const { state, waitingOn, owner, steps, pr, issue } = thread.work
  await progressService.update({ agentId, origin, state, waiting_on: waitingOn, owner, steps: steps.map(([text, done]) => ({ text, done })), pr, issue })
  const last = thread.said.at(-1)
  if (last) await db.updateTable('thread').set({ progress_at: new Date(timeOf({ at: last.at, now })) }).where('id', '=', threadId).execute()
}
