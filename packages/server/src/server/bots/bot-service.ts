import { plugins } from '../../core/plugins.ts'
import { isStarter, starterInstructions } from '@openhut/common/asks/ask.ts'
import { sql, type Kysely, type Selectable, type Transaction } from 'kysely'
import { randomBytes } from 'node:crypto'
import { SUMMARY_MAX, HIDDEN_CHARACTERS, canUse, inSidebar, type Access, type Bot, type BotRecord, type ControlRecord, type CreateBot, type BotHealth, type BotStatus, type Coder, type Grant, type UpdateBot } from '@openhut/common/bots/bot.ts'
import type { Deleted } from '@openhut/common/api.ts'
import { modelKey, splitModelKey } from '@openhut/common/models/provider.ts'
import { db, findRow } from '../platform/db.ts'
import { hosted } from '../team/hosted.ts'
import type { Database } from '../platform/db-schema.ts'
import { config } from '../platform/config.ts'
import { HttpError, messageOf } from '../platform/http-error.ts'
import { gatewayToken, newId, sameSecret, seal, unseal } from '../platform/secrets.ts'
import { agentd, botFetch, features, forgetStates, type Change } from '../../computers/runtime.ts'
import { computers } from '../../computers/computers.ts'
import { bot, type BotCtx } from '../../core/bot.ts'
import { log, emit } from '../platform/events.ts'
import { setTimeout as wait } from 'node:timers/promises'
import { liveService } from '../platform/live-service.ts'
import { deleted } from '../platform/responses.ts'
import { connectionService } from '../../plugins/connections/connection-service.ts'
import { isAdmin, type Caller } from '../team/identity.ts'
import { resolveSlots } from '../../plugins/models/model-slots.ts'
import { providerService } from '../../plugins/models/provider-service.ts'
import { discord, DiscordSecrets } from '../integrations/discord/discord.ts'
import { apply } from './apply.ts'
import { chatFiles } from '../threads/chat-files.ts'
import { removal } from './removal.ts'
import { seed } from './seed.ts'
import { activity } from '../gateway/activity.ts'
import { turns } from '../threads/turns.ts'
import { sleep } from './sleep.ts'
import { orgScope } from '../platform/org-scope.ts'
import { roster } from '../team/people.ts'

const HEALTH_MS = 5_000
const PROBE_MS = 3_000
const PROBE_FRESH_MS = 5_000
const STARTING_MS = 180_000
const IMAGE_POLL_MS = 1_000
let bootedAt = 0
const PORT_TAKEN = 'Another program answers on this bot’s port, likely another OpenHut on this computer. Quit it, then stop and start this bot.'
const DEFAULT_MODEL = 'claude:sonnet'
function connectedModel(): string | undefined {
  const picked = providerService.defaultModel()
  if (picked) return picked
  for (const { id, models } of providerService.list()) {
    const model = models.find((item) => id === 'claude' && item.id === 'sonnet' && item.on) ?? models.find((item) => item.on)
    if (model) return modelKey({ provider: id, model: model.id })
  }
}

export const defaultModel = (): string => connectedModel() ?? DEFAULT_MODEL
const JOB_MAX = 120
const GENERIC = /^(answer|reply|respond|be|keep it|stay)\b[^.!?]{0,40}\b(brief(ly)?|short|concise(ly)?|helpful|friendly|polite|clear(ly)?)[.!?]?$/i
const MAX_BOTS = 250
const FIRST_BOT_MADE = 'first_bot'
const restarting = new Set<string>()

export const botService = {
  async list({ actor }: { actor: Caller }): Promise<Bot[]> {
    const [all, states, active] = await Promise.all([everything(), bot.status(), db.selectFrom('message').innerJoin('thread', 'thread.id', 'message.thread_id').select(['thread.agent_id', (eb) => eb.fn.max('message.created_at').as('at')]).groupBy('thread.agent_id').execute()])
    const activeAt = new Map(active.map((row) => [row.agent_id, new Date(row.at).toISOString()]))
    return Promise.all(all.filter((facts) => mayUse({ access: accessOf(facts), actor })).map(async (facts) => ({ ...await botOf({ facts, actor, states }), ...activeAt.has(facts.id) && { activeAt: activeAt.get(facts.id) } })))
  },

  async get({ actor, id }: { actor: Caller; id: string }): Promise<Bot> {
    const [facts, states] = await Promise.all([botService.find({ id }), bot.status()])
    if (!mayUse({ access: accessOf(facts), actor })) throw new HttpError(404, 'That bot doesn\'t exist. It may have been deleted.')
    return botOf({ facts, actor, states })
  },

  async visibleIds({ actor }: { actor: Caller }): Promise<Set<string>> {
    return new Set((await everything()).filter((facts) => mayUse({ access: accessOf(facts), actor })).map((facts) => facts.id))
  },

  async requireVisible({ actor, id }: { actor: Caller; id: string }): Promise<void> {
    if (!(await botService.visibleIds({ actor })).has(id)) throw new HttpError(404, 'That bot doesn\'t exist. It may have been deleted.')
  },

  async find({ id }: { id: string }): Promise<BotFacts> {
    const row = await db.selectFrom('agent').selectAll().where('id', '=', id).executeTakeFirst()
    const [facts] = row ? await factsFor([row]) : []
    if (facts) return facts
    throw new HttpError(404, 'That bot doesn\'t exist. It may have been deleted.')
  },

  async requireUse({ actor, id }: { actor: Caller; id: string }): Promise<BotRow> {
    const facts = await botService.find({ id })
    if (!mayUse({ access: accessOf(facts), actor })) throw new HttpError(403, `Ask ${facts.owner || 'its owner'} to give you access to ${facts.row.name}.`)
    return facts.row
  },

  async requireOwner({ actor, id }: { actor: Caller; id: string }): Promise<BotFacts> {
    const facts = await botService.find({ id })
    if (!mayEdit({ facts, actor })) throw new HttpError(403, `Only ${facts.owner} or an admin can change ${facts.value.name}, its tools, keys and token, or answer its requests. You can chat with it.`)
    return facts
  },

  async named({ from, name }: { from: string; name: string }): Promise<{ id: string; name: string }> {
    const rows = (await db.selectFrom('agent').select(['id', 'name', 'owner_id', 'shared']).execute()).map((row) => ({ ...row, owner: row.owner_id }))
    const owner = rows.find((row) => row.id === from)?.owner
    const wanted = name.trim().replace(/^@/, '').toLowerCase()
    const found = rows.filter((row) => (row.shared || row.owner === owner) && (row.id === name.trim() || row.name.toLowerCase() === wanted))
    if (found.length > 1) throw new HttpError(409, `Two bots are called ${name}. Ask the person which one they mean.`)
    if (!found[0]) throw new HttpError(404, `No bot on your team is called ${name}. Ask the person for its exact name.`)
    return { id: found[0].id, name: found[0].name }
  },

  async create({ actor, id = newId('ag'), name, instructions, model, effort, face, shared = false, people = [], sidebars = [], summary, featured = false, first = false }: { actor: Caller; id?: string; name: string; instructions?: string; featured?: boolean; first?: boolean } & Pick<CreateBot, 'model' | 'effort' | 'face' | 'shared' | 'people' | 'sidebars' | 'summary'>): Promise<Bot> {
    const clean = cleanName(name)
    requireModel(model)
    const browser = await requireReady().then((health) => !!health.features?.browser, (err: unknown) => { if (!first) throw err; return false })
    const access = await teamOnly({ owner: actor.email, people, sidebars })
    const text = (instructions || starterInstructions(clean)).slice(0, 20_000)
    const picked = model ?? defaultModel()
    const existing = await db.transaction().execute(async (trx) => {
      await lockBotSlots(trx)
      if (first && !await markFirstBot(trx)) {
        const made = await trx.selectFrom('agent').select('id').orderBy('created_at').executeTakeFirst()
        if (!made) throw new HttpError(409, 'This team\'s first bot was already made and deleted.')
        return made.id
      }
      const net = await nextBotNet({ trx, purpose: first ? 'starter' : 'agent' })
      await trx.insertInto('agent').values({
        id, name: clean, owner_id: actor.id, instructions: text, soul: '', face: face ?? null, summary: summary?.trim() ? oneLine(summary) : '', featured,
        model: picked, ...effort && { effort }, net, web_browser: browser, shared, channel_key: seal(randomBytes(24).toString('hex')),
      }).execute()
      return null
    })
    if (existing) return botService.get({ actor, id: existing })
    await setAccess({ id, ...access })
    emit({ name: 'agent.created', actor, target: { type: 'agent', id, name: clean, model: picked } })
    await tellBot(id)
    return botService.get({ actor, id })
  },

  update({ actor, id, patch }: { actor: Caller; id: string; patch: UpdateBot }): Promise<Bot> {
    return updated({ actor, id, patch })
  },

  async delete({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'agent'>> {
    const facts = await botService.find({ id })
    if (!mayEdit({ facts, actor })) throw new HttpError(403, `Only ${facts.value.name}'s owner or an admin of this team can delete it.`)
    await leaveAll(id)
    await bot.remove(id, { keep: true }).catch((err: unknown) => log.warn({ event: 'agent.remove_failed', agent: id, error: messageOf(err) }))
    await db.deleteFrom('agent').where('id', '=', id).execute()
    emit({ name: 'agent.deleted', actor, target: { type: 'agent', id, name: facts.value.name } })
    return deleted({ id, object: 'agent' })
  },

  async wipe(): Promise<void> {
    for (const { id } of await db.selectFrom('agent').select('id').execute()) {
      await leaveAll(id)
      await bot.remove(id).catch((err: unknown) => log.warn({ event: 'agent.wipe_failed', agent: id, error: messageOf(err) }))
    }
    await db.deleteFrom('agent').execute()
  },

  async ownerOf({ id }: { id: string }): Promise<Caller> {
    const facts = await botService.find({ id })
    const person = await db.selectFrom(roster()).select(['id', 'email', 'role']).where('email', '=', facts.owner).where('removed_at', 'is', null).executeTakeFirst()
    if (!person) throw new HttpError(409, `${facts.value.name}'s owner isn't on the team any more, so it can't change itself. An admin can make someone else its owner.`)
    return person
  },

  async retryApply({ actor, id }: { actor: Caller; id: string }): Promise<Bot> {
    await requireOwner({ actor, id })
    await apply.request(id)
    return botService.get({ actor, id })
  },

  async wake({ actor, id }: { actor: Caller; id: string }): Promise<{ object: 'agent_wake'; id: string; woken: boolean }> {
    await botService.requireUse({ actor, id })
    await sleep.awake(id)
    return { object: 'agent_wake', id, woken: true }
  },

  restartPending(id: string): boolean {
    return restarting.has(id)
  },

  async reapply({ id }: { id: string }): Promise<void> {
    await put({ row: await rowOf(id) })
    probes.delete(id)
  },

  async stopAll(): Promise<void> {
    for (const [id, state] of Object.entries((await bot.status()) ?? {})) {
      if (state === 'running') await bot.stop(id).catch((err: unknown) => log.warn({ event: 'agent.stop_failed', agent: id, error: messageOf(err) }))
    }
  },

  async statuses(): Promise<Record<string, { status: BotStatus; asleep: boolean; health: BotHealth | null; detail?: string }>> {
    const rows = await db.selectFrom('agent').selectAll().execute()
    const states = await bot.status()
    return Object.fromEntries(await Promise.all(rows.map(async (row) => {
      const { health, detail } = await healthOf({ row, state: states?.[row.id] })
      return [row.id, { status: statusOf(states?.[row.id]), asleep: !row.awake, health: health === 'setup_failed' ? 'not_answering' : health, ...detail && { detail } }] as const
    })))
  },

  async byToken({ token }: { token: string }): Promise<GatewayBot | undefined> {
    const row = await db.selectFrom('agent').select(['id', 'owner_id', 'net', 'token_epoch']).where('id', '=', token.split('.')[0]).executeTakeFirst()
    if (!row || !sameSecret({ given: token, expected: gatewayToken({ id: row.id, epoch: row.token_epoch }) })) return undefined
    return { id: row.id, owner_id: row.owner_id, net: row.net }
  },

  async revokeToken({ actor, id }: { actor: Caller; id: string }): Promise<Bot> {
    await botService.requireOwner({ actor, id })
    await db.updateTable('agent').set((eb) => ({ token_epoch: eb('token_epoch', '+', 1) })).where('id', '=', id).execute()
    emit({ name: 'agent.token_revoked', actor, target: { type: 'agent', id } })
    await tellBot(id)
    return botService.get({ actor, id })
  },

  async listGrants({ botId, connectionId }: { botId?: string; connectionId?: string }): Promise<Grant[]> {
    const all = botId ? [await botService.find({ id: botId })] : await everything()
    return all.flatMap((facts) => facts.control.grants.filter((grant) => !connectionId || grant.connection === connectionId)
      .map((grant) => grantOf({ botId: facts.id, connectionId: grant.connection, at: grant.at })))
  },

  createGrant({ actor, agentId: botId, connectionId }: { actor: Caller; agentId: string; connectionId: string }): Promise<Grant> {
    return granted({ actor, botId, connectionId })
  },

  deleteGrant({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'grant'>> {
    return ungranted({ actor, id })
  },

  async adoptPlan({ actor }: { actor?: Caller }): Promise<void> {
    if (!config.cloud) return
    const model = connectedModel()
    if (!model) return
    const rows = await db.selectFrom('agent').select(['id', 'model']).execute()
    for (const row of rows) {
      const current = splitModelKey(row.model)
      if (current && providerService.connected(current.provider)) continue
      const changed = await db.updateTable('agent').set({ model }).where('id', '=', row.id).where('model', '=', row.model).returning('id').executeTakeFirst()
      if (!changed) continue
      await tellBot(row.id)
      emit({ name: 'agent.updated', actor, target: { type: 'agent', id: row.id, fields: ['model'] } })
    }
    await db.updateTable('org').set({ needs_model: false }).where('id', '=', orgScope.current()).where('needs_model', '=', true).execute()
  },

  async sync(): Promise<void> {
    const { states } = await agentd.ps()
    for (const id of Object.keys(states)) {
      if (await orgScope.everywhere(() => db.selectFrom('agent').select('id').where('id', '=', id).executeTakeFirst())) continue
      await bot.remove(id, { keep: true })
      log.info({ event: 'agent.stray_removed', agent: id })
    }
    for (const row of await db.selectFrom('agent').select('id').execute()) {
      await apply.request(row.id).catch((err: unknown) => log.warn({ event: 'agent.sync_failed', agent: row.id, error: messageOf(err) }))
    }
  },

  // A connected computer came back: stop what no longer belongs there, then set up what does.
  async syncOn(on: { id: string; name: string }): Promise<void> {
    const { states } = await agentd.ps({ on })
    for (const [id, state] of Object.entries(states)) {
      const found = await orgScope.everywhere(() => db.selectFrom('agent').select('computer_id').where('id', '=', id).executeTakeFirst())
      if (found?.computer_id === on.id) continue
      if (!found) await agentd.remove({ id, trash: true, on })
      else if (state !== 'exited') await agentd.stop({ id, on })
    }
    for (const { id } of await db.selectFrom('agent').select('id').where('computer_id', '=', on.id).execute()) await tellBot(id)
    forgetStates()
  },

  async leaveComputer({ actor, id }: { actor: Caller; id: string }): Promise<void> {
    turns.stopBot(id)
    await db.updateTable('agent').set((eb) => ({ computer_id: null, awake: false, token_epoch: eb('token_epoch', '+', 1) })).where('id', '=', id).execute()
    void tellBot(id)
    emit({ name: 'agent.updated', actor, target: { type: 'agent', id, fields: ['computerId'] } })
  },

  // Just booted: its bots are still coming up, so a message waits for them instead of failing.
  booting: (): boolean => Date.now() - bootedAt < STARTING_MS,

  async boot(): Promise<void> {
    bootedAt = Date.now()
    seed.start()
    await orgScope.each(() => botService.sync()).catch((err: unknown) => log.info({ event: 'agent.sync_waits', error: messageOf(err) }))
    await orgScope.each(() => sleep.boot()).catch((err: unknown) => log.error({ event: 'sleep.boot_failed', error: messageOf(err) }))
    setInterval(() => void orgScope.each(watchHealth).catch((err: unknown) => log.warn({ event: 'health.watch_failed', error: messageOf(err) })), HEALTH_MS)
  },
}

export function mayEdit({ facts, actor }: { facts: BotFacts; actor: Caller }): boolean {
  return facts.owner === actor.email || isAdmin(actor)
}

function modelNameOf(key: string): string | null {
  const split = splitModelKey(key)
  return split ? providerService.catalog(split.provider).find((model) => model.id === split.model)?.name ?? null : null
}

export function placeOf(row: Pick<BotRow, 'shared'>): { personal: boolean } {
  return { personal: !row.shared }
}

async function granted({ actor, botId, connectionId }: { actor: Caller; botId: string; connectionId: string }): Promise<Grant> {
  await requireOwner({ actor, id: botId })
  await connectionService.get({ actor, id: connectionId })
  await db.insertInto('connection_access').values({ id: newId('gr'), agent_id: botId, connection_id: connectionId }).onConflict((oc) => oc.columns(['connection_id', 'agent_id']).doNothing()).execute()
  await tellBot(botId)
  const at = (await botService.find({ id: botId })).control.grants.find((each) => each.connection === connectionId)?.at ?? new Date().toISOString()
  const grant = grantOf({ botId, connectionId, at })
  emit({ name: 'grant.created', actor, target: { type: 'grant', id: grant.id, agentId: botId, connectionId } })
  return grant
}

async function ungranted({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'grant'>> {
  const [botId = '', connectionId = ''] = id.split('~')
  const facts = await requireOwner({ actor, id: botId })
  if (!facts.control.grants.some((grant) => grant.connection === connectionId)) throw new HttpError(404, 'That grant doesn\'t exist. It may have been removed already.')
  await db.deleteFrom('connection_access').where('agent_id', '=', botId).where('connection_id', '=', connectionId).execute()
  await tellBot(botId)
  emit({ name: 'grant.deleted', actor, target: { type: 'grant', id, agentId: botId, connectionId } })
  return deleted({ id, object: 'grant' })
}

async function updated({ actor, id, patch }: { actor: Caller; id: string; patch: UpdateBot }): Promise<Bot> {
  const found = await botService.find({ id })
  const { codeExecution, browser, coders, model, effort, shared, people, sidebars, summary, wanted, computerId, ...rest } = patch
  const fields = { ...rest, ...summary !== undefined && { summary: oneLine(summary) } }
  const controls = codeExecution !== undefined || browser !== undefined || coders !== undefined || model !== undefined || effort !== undefined || shared !== undefined || people !== undefined || sidebars !== undefined
  if (controls && !mayEdit({ facts: found, actor })) throw new HttpError(403, `Only ${found.owner} or an admin can change where ${found.value.name} runs, its model, what it can run, or who can use it.`, { param: Object.keys(patch)[0] })
  if (!controls && !mayEdit({ facts: found, actor })) throw new HttpError(403, `Only ${found.owner} or an admin can change ${found.value.name}. You can chat with it.`)
  requireModel(model === found.control?.model ? undefined : model)
  if (browser && !(await features()).browser) throw new HttpError(409, 'This server can\'t give bots a browser.', { param: 'browser' })
  if (computerId !== undefined && computerId !== found.row.computer_id) await moveTo({ actor, row: found.row, computerId })
  const facts = found
  const personal = shared === undefined ? facts.personal : !shared
  const access = people || sidebars ? await teamOnly({ owner: facts.owner, people: people ?? facts.control.people, sidebars: sidebars ?? facts.control.sidebars }) : undefined
  const name = fields.name === undefined ? undefined : cleanName(fields.name)
  const value: BotRecord = { ...facts.value, ...name && fields.instructions === undefined && isStarter(facts.value) && { instructions: starterInstructions(name) }, ...fields, ...name && { name } }
  const left = computerId !== undefined && found.row.computer_id !== null && computerId !== found.row.computer_id
  await db.updateTable('agent').set((eb) => ({
    ...left && { token_epoch: eb('token_epoch', '+', 1) },
    name: value.name, instructions: value.instructions, soul: value.soul, face: value.face, summary: value.summary ?? '', featured: value.featured, auto_archive_days: value.autoArchiveDays,
    shared: !personal, ...model && { model }, ...effort && { effort }, ...computerId !== undefined && { computer_id: computerId }, ...codeExecution !== undefined && { code_execution: codeExecution }, ...browser !== undefined && { web_browser: browser }, ...coders && { coders: [...new Set(coders)] },
  })).where('id', '=', id).execute()
  if (access) await setAccess({ id, ...access })
  await tellBot(id)
  if (wanted === 'running') await sleep.awake(id)
  if (wanted === 'stopped') await sleep.rest(id)
  emit({ name: 'agent.updated', actor, target: { type: 'agent', id, fields: Object.keys(patch) } })
  return botService.get({ actor, id })
}

async function moveTo({ actor, row, computerId }: { actor: Caller; row: BotRow; computerId: string | null }): Promise<void> {
  if (!isAdmin(actor)) throw new HttpError(403, 'Only an owner or admin can change which computer a bot uses.', { param: 'computerId' })
  if (turns.busy(row.id)) throw new HttpError(409, `${row.name} is working. Change its computer when it's done.`, { param: 'computerId' })
  if (computerId) await computers.requireUp(computerId)
  const from = await computers.of(row.id)
  if (from && computers.trouble(from)) await db.updateTable('agent').set({ awake: false }).where('id', '=', row.id).execute()
  else await sleep.rest(row.id)
  if (from && !computers.trouble(from)) await agentd.stop({ id: row.id })
  if (!row.computer_id) await (await hosted())?.compute.read({ botId: row.id, claim: false })
}

async function put({ row }: { row: BotRow }): Promise<Change> {
  if (!row.computer_id && !await imageReady({ ms: STARTING_MS })) throw new HttpError(503, 'OpenHut is still loading what bots need to run. It keeps trying.')
  const change = await applied(row, bot.setup({ ctx: await ctxOf(row), browser: row.web_browser && !row.computer_id, running: row.awake, restart: false }))
  if (change === 'pending') restartWhenQuiet(row.id)
  endTurns({ id: row.id, change })
  return change
}

function endTurns({ id, change }: { id: string; change: Change }): void {
  if (change === 'restarted' || change === 'stopped') turns.stopBot(id)
}

function restartWhenQuiet(id: string): void {
  if (restarting.has(id)) return
  restarting.add(id)
  void activity.quiet({ botId: id, ms: config.quietMs })
    .then(async () => {
      if (turns.busy(id)) return void setTimeout(() => restartWhenQuiet(id), config.quietMs)
      const row = await rowOf(id)
      endTurns({ id, change: await applied(row, bot.setup({ ctx: await ctxOf(row), browser: row.web_browser && !row.computer_id, running: row.awake })) })
    })
    .catch((err: unknown) => log.warn({ event: 'agent.restart_failed', agent: id, error: messageOf(err) }))
    .finally(() => {
      restarting.delete(id)
      probes.delete(id)
    })
}

async function requireOwner({ actor, id }: { actor: Caller; id: string }): Promise<BotFacts> {
  const facts = await botService.find({ id })
  if (!mayEdit({ facts, actor })) throw new HttpError(403, `Only ${facts.owner} or an admin can change what ${facts.value.name} can use.`)
  return facts
}

async function requireReady() {
  const health = await agentd.health()
  if (health.imageReady === false) throw new HttpError(409, 'OpenHut is still getting ready (loading what bots need to run). This happens once. Try again in a few minutes.')
  return health
}

async function leaveAll(id: string): Promise<void> {
  for (const leave of removal.all()) await leave(id).catch((err: unknown) => log.warn({ event: 'agent.child_not_removed', agent: id, error: messageOf(err) }))
}

function mayUse({ access, actor }: { access: Access; actor: Caller }): boolean {
  return isAdmin(actor) || canUse(access, actor.email)
}

function accessOf(facts: Pick<BotFacts, 'personal' | 'owner' | 'control'>): Access {
  return { owner: facts.owner, shared: !facts.personal, people: facts.control.people, sidebars: facts.control.sidebars }
}

async function teamOnly({ owner, people, sidebars }: { owner: string; people: string[]; sidebars: string[] }): Promise<{ people: string[]; sidebars: string[] }> {
  const members = new Set([owner, ...(await db.selectFrom(roster()).select('email').where('removed_at', 'is', null).execute()).map((row) => row.email)])
  const clean = (emails: string[]) => [...new Set(emails.map((email) => email.toLowerCase()))].filter((email) => email !== owner)
  const outside = [...clean(people), ...clean(sidebars)].find((email) => !members.has(email))
  if (outside) throw new HttpError(400, `${outside} isn’t on this team yet. Invite them first.`, { param: 'people' })
  return { people: clean(people), sidebars: clean(sidebars) }
}

async function everything(): Promise<BotFacts[]> {
  return factsFor(await db.selectFrom('agent').selectAll().orderBy('created_at').execute())
}

async function factsFor(rows: BotRow[]): Promise<BotFacts[]> {
  if (!rows.length) return []
  const ids = rows.map((row) => row.id)
  const [people, access, grants] = await Promise.all([
    db.selectFrom(roster()).select(['id', 'email']).execute(),
    db.selectFrom('agent_access').select(['agent_id', 'member_id', 'kind']).where('agent_id', 'in', ids).execute(),
    db.selectFrom('connection_access').select(['agent_id', 'connection_id', 'created_at']).where('agent_id', 'in', ids).orderBy('created_at').execute(),
  ])
  const email = new Map(people.map((person) => [person.id, person.email]))
  const emails = ({ id, kind }: { id: string; kind: 'use' | 'sidebar' }) => access.filter((each) => each.agent_id === id && each.kind === kind).flatMap((each) => email.get(each.member_id) ?? [])
  return rows.map((row) => ({
    id: row.id, owner: email.get(row.owner_id) ?? '', personal: !row.shared, row,
    value: { name: row.name, instructions: row.instructions, soul: row.soul, face: row.face, autoArchiveDays: row.auto_archive_days, ...row.summary && { summary: row.summary }, featured: row.featured, createdAt: new Date(row.created_at).toISOString() },
    control: {
      model: row.model, codeExecution: row.code_execution, browser: row.web_browser && !row.computer_id, coders: row.coders as Coder[],
      grants: grants.filter((each) => each.agent_id === row.id).map((each) => ({ connection: each.connection_id, at: new Date(each.created_at).toISOString() })),
      people: emails({ id: row.id, kind: 'use' }), sidebars: emails({ id: row.id, kind: 'sidebar' }),
    },
  }))
}

async function setAccess({ id, people, sidebars }: { id: string; people: string[]; sidebars: string[] }): Promise<void> {
  const members = await db.selectFrom(roster()).select(['id', 'email']).where('removed_at', 'is', null).execute()
  const idsOf = (emails: string[]) => members.filter((member) => emails.includes(member.email)).map((member) => member.id)
  await db.deleteFrom('agent_access').where('agent_id', '=', id).execute()
  const rows = [...idsOf(people).map((member) => ({ agent_id: id, member_id: member, kind: 'use' as const })), ...idsOf(sidebars).map((member) => ({ agent_id: id, member_id: member, kind: 'sidebar' as const }))]
  if (rows.length) await db.insertInto('agent_access').values(rows).execute()
}

export async function firstBotMade(): Promise<boolean> {
  return !!await db.selectFrom('setting').select('name').where('name', '=', FIRST_BOT_MADE).executeTakeFirst()
}

export async function markFirstBot(source: Kysely<Database> = db): Promise<boolean> {
  return !!await source.insertInto('setting').values({ name: FIRST_BOT_MADE, value: 'made' }).onConflict((oc) => oc.column('name').doNothing()).returning('name').executeTakeFirst()
}

async function lockBotSlots(trx: Transaction<Database>): Promise<void> {
  await sql`lock table agent in share row exclusive mode`.execute(trx)
}

export async function reserveFirstBot(trx: Transaction<Database>): Promise<void> {
  await lockBotSlots(trx)
  await nextBotNet({ trx, purpose: 'team' })
}

async function nextBotNet({ trx, purpose }: { trx: Transaction<Database>; purpose: 'team' | 'starter' | 'agent' }): Promise<number> {
  const used = new Set((await orgScope.everywhere(() => trx.selectFrom('agent').select('net').execute())).map((row) => row.net))
  if (config.cloud && purpose !== 'starter') {
    const pending = await orgScope.everywhere(() => trx.selectFrom('org')
      .where('id', 'not in', trx.selectFrom('setting').select('org_id').where('name', '=', FIRST_BOT_MADE))
      .select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow())
    if (used.size + Number(pending.count) >= MAX_BOTS) {
      const kind = purpose === 'team' ? 'team' : 'agent'
      throw new HttpError(409, `OpenHut Cloud has no room for another ${kind} right now. Try again later.`)
    }
  }
  for (let net = 1; net <= MAX_BOTS; net++) if (!used.has(net)) return net
  throw new HttpError(409, `This server already runs ${MAX_BOTS} bots, the most it can.`)
}

async function discordUserOf(botId: string): Promise<string | null> {
  const channel = await db.selectFrom('channel').select('secrets').where('agent_id', '=', botId).where('kind', '=', 'discord').where('status', '=', 'connected').executeTakeFirst()
  if (!channel) return null
  try {
    return discord.appIdOf(DiscordSecrets.parse(JSON.parse(unseal(channel.secrets))).botToken)
  } catch {
    return null
  }
}

async function botOf({ facts, actor, states }: { facts: BotFacts; actor: Caller; states: Record<string, string> | undefined }): Promise<Bot> {
  const { value, control, row } = facts
  const health = await healthOf({ row, state: states?.[facts.id] })
  const discordUserId = await discordUserOf(facts.id)
  return {
    id: facts.id, object: 'agent', name: value.name, ownerId: facts.owner, ownerName: facts.owner, model: control?.model ?? defaultModel(), effort: row.effort, modelName: modelNameOf(control?.model ?? defaultModel()), wanted: 'running', asleep: !row?.awake, computer: await computerOf(row),
    status: statusOf(states?.[facts.id]), health: health.health, healthDetail: health.detail, summary: value.summary ?? '', about: value.summary || jobOf({ instructions: value.instructions, name: value.name }), featured: value.featured, discordUserId, net: row.net,
    instructions: value.instructions, soul: value.soul, codeExecution: control?.codeExecution ?? true, browser: !row.computer_id && (control?.browser ?? false), coders: control?.coders ?? [], face: value.face, canEdit: mayEdit({ facts, actor }),
    changedBy: null, shared: !facts.personal, people: facts.control?.people ?? [], sidebars: facts.control?.sidebars ?? [], inSidebar: inSidebar(accessOf(facts), actor.email), owner: facts.owner,
    canManage: mayEdit({ facts, actor }), ...apply.state(facts.id), autoArchiveDays: value.autoArchiveDays, createdAt: value.createdAt,
  }
}

async function computerOf(row: BotRow): Promise<Bot['computer']> {
  return row.computer_id ? await db.selectFrom('team_computer').select(['id', 'name']).where('id', '=', row.computer_id).executeTakeFirst() ?? null : null
}

async function watchHealth(): Promise<void> {
  if (!liveService.followed()) return healths.clear()
  const states = await bot.status()
  if (!states) return
  for (const row of await db.selectFrom('agent').selectAll().execute()) {
    const seen = `${statusOf(states[row.id])}:${(await healthOf({ row, state: states[row.id] })).health}`
    if (healths.has(row.id) && healths.get(row.id) !== seen) emit({ name: 'agent.health_changed', target: { type: 'agent', id: row.id, health: seen } })
    healths.set(row.id, seen)
  }
}

let imagesReady = false

export async function imageReady({ ms }: { ms: number }): Promise<boolean> {
  const until = Date.now() + ms
  while (!imagesReady) {
    const health = await agentd.health().catch(() => undefined)
    if (health?.imageReady !== false) {
      imagesReady = !!health
      return true
    }
    if (Date.now() >= until) return false
    await wait(IMAGE_POLL_MS)
  }
  return true
}

function requireModel(model: string | undefined): void {
  if (model) providerService.requireUsable({ key: model, param: 'model' })
}

const rowOf = (id: string): Promise<BotRow> => findRow({ table: 'agent', id, missing: 'That bot doesn\'t exist. It may have been deleted.' })

async function tellBot(id: string): Promise<void> {
  await apply.request(id).catch((err: unknown) => log.warn({ event: 'agent.reapply_failed', agent: id, error: messageOf(err) }))
}

export const botContext = (row: BotRow) => ctxOf(row)

async function ctxOf(row: BotRow): Promise<Omit<BotCtx, 'gateway'>> {
  const slots = resolveSlots({ model: row.model, catalog: providerService.catalog })
  return {
    agent: { ...row, slots }, token: gatewayToken({ id: row.id, epoch: row.token_epoch }), channelKey: unseal(row.channel_key),
    connections: await connectionService.reachable({ bot: row }),
    secrets: (await db.selectFrom('agent_key').select(['name', 'hosts', 'placement']).where('agent_id', '=', row.id).orderBy('name').execute()).map(({ name, hosts, placement }) => ({ name, hosts: JSON.parse(hosts) as string[], placement: placement === 'body' ? 'body' as const : 'header' as const })),
  }
}

function statusOf(state: string | undefined): BotStatus {
  switch (state) {
    case 'running': return 'running'
    case 'paused':
    case 'exited':
    case 'created': return 'stopped'
    default: return 'missing'
  }
}

const probes = new Map<string, Probe>()
const healths = new Map<string, string>()
const setupFailures = new Map<string, string>()

async function applied<T>(row: Pick<BotRow, 'id'>, apply: Promise<T>): Promise<T> {
  try {
    const done = await apply
    setupFailures.delete(row.id)
    return done
  } catch (err) {
    setupFailures.set(row.id, messageOf(err))
    throw err
  }
}

async function healthOf({ row, state }: { row: BotRow; state: string | undefined }): Promise<Health> {
  const failed = setupFailures.get(row.id)
  if (failed) return { health: 'setup_failed', detail: failed }
  const provider = splitModelKey(row.model)?.provider ?? 'claude'
  if (config.modelMode === 'claude' && !providerService.connected(provider)) return { health: 'no_seat', detail: `${providerService.get({ id: provider }).name} isn't connected on this computer, so its model can't answer. Connect it under Settings › AI Providers.` }
  const own = await computers.of(row.id)
  const trouble = own && computers.trouble(own)
  if (trouble) return { health: 'not_answering', detail: trouble }
  if (state !== 'running') {
    probes.delete(row.id)
    return { health: null, detail: '' }
  }
  if (config.fakeAgents || own) return { health: 'answering', detail: '' }
  const last = await probe({ row, fresh: false })
  if (!last.detail) return { health: 'answering', detail: '' }
  return { health: last.detail === PORT_TAKEN || Date.now() - last.failingSince > STARTING_MS ? 'not_answering' : 'starting', detail: last.detail }
}

async function probe({ row, fresh }: { row: BotRow; fresh: boolean }): Promise<Probe> {
  const last = probes.get(row.id)
  if (last && !fresh && Date.now() - last.at < PROBE_FRESH_MS) return last
  const detail = await botFetch({ bot: row, path: '/health', init: { headers: { authorization: `Bearer ${unseal(row.channel_key)}` }, signal: AbortSignal.timeout(PROBE_MS) } })
    .then((res) => res.ok ? '' : res.status === 401 || res.status === 403 ? PORT_TAKEN : 'The bot returned an error.')
    .catch((err: unknown) => unreachable(err))
  const next = { at: Date.now(), detail, failingSince: detail && last?.detail ? last.failingSince : Date.now() }
  probes.set(row.id, next)
  return next
}

export function unreachable(err: unknown): string {
  if (err instanceof Error && err.name === 'TimeoutError') return `The bot didn't answer within ${PROBE_MS / 1000} seconds.`
  return 'The bot isn\'t answering.'
}

type Probe = { at: number; detail: string; failingSince: number }
type Health = { health: BotHealth | null; detail: string }

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, SUMMARY_MAX)

export const jobOf = ({ instructions, name }: { instructions: string; name: string }): string => {
  const first = instructions.split('\n').map((each) => each.trim()).find((each) => each && !each.startsWith('#')) ?? ''
  const line = first.replace(new RegExp(`^You are ${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[.,]\\s*`, 'i'), '')
  const sentence = (/^.*?[.!?](?=\s|$)/.exec(line)?.[0] ?? line).slice(0, JOB_MAX)
  if (instructions === starterInstructions(name) || GENERIC.test(sentence)) return ''
  return sentence.charAt(0).toUpperCase() + sentence.slice(1)
}

function grantOf({ botId, connectionId, at }: { botId: string; connectionId: string; at: string }): Grant {
  return { id: `${botId}~${connectionId}`, object: 'grant', agentId: botId, connectionId, createdAt: at }
}

export function cleanName(name: string): string {
  const clean = [...name.replace(HIDDEN_CHARACTERS, '').trim()].slice(0, 40).join('').trim()
  if (!/[\p{L}\p{N}]/u.test(clean)) throw new HttpError(400, 'Give the bot a name with letters or digits.', { param: 'name' })
  return clean
}

export type BotRow = Selectable<Database['agent']>
export type GatewayBot = { id: string; owner_id: string; net: number }
export type BotFacts = { id: string; owner: string; personal: boolean; value: BotRecord; control: ControlRecord; row: BotRow }

apply.use(async (id) => {
  if (!await db.selectFrom('agent').select('id').where('id', '=', id).executeTakeFirst()) return
  await botService.reapply({ id })
  for (const plugin of plugins()) await plugin.applied?.(id)
  await chatFiles.stage(id)
})
