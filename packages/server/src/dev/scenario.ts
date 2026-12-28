import { readFileSync } from 'node:fs'
import { roles } from '@openhut/common/brand/catalog.ts'
import type { ChatMessage } from '@openhut/common/threads/thread.ts'
import { acme } from '@openhut/scenario/acme.ts'
import { timeOf, type Said, type World, type WorldThread } from '@openhut/scenario/world.ts'
import { asks } from '../core/asks.ts'
import { requestPublish } from '../plugins/apps/apps.ts'
import { artifactService } from '../plugins/artifacts/service.ts'
import { progressService } from '../plugins/progress/service.ts'
import { botService } from '../server/bots/bot-service.ts'
import { db } from '../server/platform/db.ts'
import { log } from '../server/platform/events.ts'
import { HttpError } from '../server/platform/http-error.ts'
import { orgScope } from '../server/platform/org-scope.ts'
import { newId } from '../server/platform/secrets.ts'
import { memberOf, type Caller } from '../server/team/identity.ts'
import { threadService } from '../server/threads/thread-service.ts'
import { seedRun } from './seed-run.ts'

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
  const hut = await botService.create({ actor: owner, id: 'ag_eggchief', name: 'Vesper', face: JSON.stringify({ seed: 'egghead', head: 'vesper', color: '#6285ff' }), featured: true, shared: true })
  const ids: Record<string, string> = { hut: hut.id }
  for (const each of world.agents) {
    const head = Object.hasOwn(roles, each.key) ? roles[each.key as keyof typeof roles] : undefined
    const face = head && JSON.stringify({ seed: each.key, head })
    const bot = await botService.create({ actor: owner, face, name: each.name, instructions: each.instructions, model: each.model, summary: each.summary, shared: true })
    await botService.update({ actor: owner, id: bot.id, patch: { wanted: each.running ? 'running' : 'stopped' } })
    ids[each.key] = bot.id
  }
  for (const thread of world.threads) await addThread({ thread, ids, now })
  for (const { agent, html } of world.apps) {
    const botId = ids[agent]!
    const { id, ver } = await artifactService.publish({ botId, createdBy: owner.id, files: [{ path: 'index.html', text: readFileSync(html, 'utf8') }] })
    await requestPublish({ bot: botId, artifact: id, version: ver })
  }
  for (const { id } of await db.selectFrom('message').select('id').execute()) await db.updateTable('message').set({ created_at: new Date(parseInt(id.slice(4, 13), 36)) }).where('id', '=', id).execute()
  threadService.reread()
  log.info({ event: 'scenario.loaded', name, agents: world.agents.length, threads: world.threads.length })
}

async function addPeople(world: World): Promise<Caller> {
  let owner: Caller | undefined
  for (const person of world.people) {
    const taken = person.role === 'owner' && await db.selectFrom('member').select('account_id').where('role', '=', 'owner').executeTakeFirst()
    if (taken) {
      await db.updateTable('account').set({ email: person.email, name: person.name }).where('id', '=', taken.account_id).execute()
      owner = await memberOf(taken.account_id)
      continue
    }
    const account = await db.insertInto('account').values({ id: newId('acc'), email: person.email, name: person.name })
      .onConflict((oc) => oc.column('email').doUpdateSet({ name: person.name })).returning('id').executeTakeFirstOrThrow()
    const held = await db.selectFrom('member').select('id').where('account_id', '=', account.id).executeTakeFirst()
    if (!held) await db.insertInto('member').values({ id: newId('usr'), account_id: account.id, role: person.role }).execute()
    if (person.role === 'owner') owner = await memberOf(account.id)
  }
  if (!owner) throw new HttpError(500, 'A world needs an owner.')
  return owner
}

async function addRun({ said, botId, threadId, now }: { said: Said; botId: string; threadId: string; now: number }): Promise<string | undefined> {
  if (!said.run) return undefined
  const { coder, title, status, plan, notes } = said.run
  const at = new Date(timeOf({ at: said.at, now }))
  return seedRun({ agentId: botId, parentId: threadId, coder, title, status, session: 'demo', cwd: '~', plan, notes, startedAt: at, finishedAt: at })
}

async function startThread({ thread, botId, now }: { thread: WorldThread; botId: string; now: number }): Promise<string> {
  const [first] = thread.said
  if (!first) throw new HttpError(500, `The thread ${thread.key} needs a first message.`)
  const origin = { platform: thread.origin ?? 'app', label: thread.label ?? 'OpenHut' } as const
  const title = thread.title ?? thread.key
  const messageId = threadService.inboundId({ threadId: botId, at: new Date(timeOf({ at: first.at, now })), ref: thread.key.replace(/\W/g, '') })
  const from = first.from.includes('@') ? { author: first.from } : { via: threadService.viaOf({ ...origin, title }) }
  await threadService.add({ threadId: botId, messages: [{ id: messageId, role: 'user', parts: [{ type: 'text', text: 'author' in from ? first.text : title }], metadata: { ...from, to: [], overheard: true } }] })
  const id = await threadService.startOn({ botId, messageId })
  await db.updateTable('thread').set({ title, title_by: 'person', origin: JSON.stringify(origin) }).where('id', '=', id).execute()
  return id
}

async function addThread({ thread, ids: botIds, now }: { thread: WorldThread; ids: Record<string, string>; now: number }): Promise<void> {
  const botId = botIds[thread.agent]!
  const threadId = thread.key === 'main' ? botId : await startThread({ thread, botId, now })
  let asked: string | undefined
  const runs: (string | undefined)[] = []
  for (const said of thread.said) runs.push(await addRun({ said, botId: botIds[said.from] ?? botId, threadId, now }))
  const ids = thread.said.map((said, index) => threadService.inboundId({ threadId, at: new Date(timeOf({ at: said.at, now }) + index), ref: `scenario${index}` }))
  const messages: ChatMessage[] = thread.said.map((said, index) => {
    const id = ids[index]!
    const by = botIds[said.from]
    if (!by) {
      asked = id
      return { id, role: 'user', parts: [{ type: 'text', text: said.text }], metadata: { author: said.from, to: [botId] } }
    }
    const run = runs[index]
    return { id, role: 'assistant', parts: [...said.parts ?? [], { type: 'text', text: said.text }, ...run && said.run ? [{ type: 'data-runs', data: [{ id: run, coder: said.run.coder, title: said.run.title }] }] : []], metadata: { ...by !== botId && { agentId: by }, ...asked && { answered: asked } } }
  })
  await threadService.add({ threadId, messages })
  await threadService.tellMain(threadId)
  const origin = { platform: 'api_server', chat_id: threadId }
  if (thread.card) await asks.create({ botId, kind: 'send_card', input: thread.card, description: 'Needs your answer before it can go on.', origin })
  if (!thread.work) return
  const { state, waitingOn, steps, pr, issue } = thread.work
  await progressService.update({ botId, origin, state, waiting_on: waitingOn, steps: steps.map(([text, done]) => ({ text, done })), pr, issue })
  const last = thread.said.at(-1)
  if (last) await db.updateTable('thread').set({ progress_at: new Date(timeOf({ at: last.at, now })) }).where('id', '=', threadId).execute()
}
