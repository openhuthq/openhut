import { sql } from 'kysely'
import { type Skill, type UpdateSkill } from '@openhut/common/bots/skill.ts'
import { bot } from '../../core/bot.ts'
import { db } from '../../server/platform/db.ts'
import { emit, log } from '../../server/platform/events.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import type { Caller } from '../../server/team/identity.ts'
import { sleep } from '../../server/bots/sleep.ts'
import { botService, mayEdit, type BotFacts } from '../../server/bots/bot-service.ts'

const SEPARATOR = '~'
const SKILL_ID = /^(ag_[a-z0-9]{8})~([A-Za-z0-9][\w.-]{0,63}(?:~[A-Za-z0-9][\w.-]{0,63}){0,2})$/
const SKILL_PATH = /^[A-Za-z0-9][\w.-]{0,63}(?:\/[A-Za-z0-9][\w.-]{0,63}){0,2}$/
const HEAD_BYTES = 4096
const MISSING = 'That skill doesn\'t exist. The bot may have removed it.'
export const LEARNED_LIMIT = 10

type Row = { agent_id: string; path: string; body: string; built_in: boolean; edited: boolean }

export const skillService = {
  async list({ actor, botId }: { actor: Caller; botId: string }): Promise<Skill[]> {
    await botService.requireVisible({ actor, id: botId })
    const rows = await rowsOf(botId)
    // What's saved shows at once, and a change found on the computer refreshes the list. Looking never wakes a sleeping computer.
    if (!rows.length || await sleep.isAwake(botId)) skillService.sync(botId).catch((err: unknown) => log.warn({ event: 'skills.sync_failed', agent: botId, error: messageOf(err) }))
    return rows.map((row) => skillOf({ row, body: null }))
      .sort((a, b) => Number(a.builtIn) - Number(b.builtIn) || a.name.localeCompare(b.name))
  },

  async get({ actor, id }: { actor: Caller; id: string }): Promise<Skill> {
    const { agentId: botId, path } = partsOf(id)
    await botService.requireVisible({ actor, id: botId })
    const row = await rowOf({ botId, path })
    if (!row) throw new HttpError(404, MISSING)
    return skillOf({ row, body: row.body })
  },

  async update({ actor, id, patch }: { actor: Caller; id: string; patch: UpdateSkill }): Promise<Skill> {
    const { agentId: botId, path } = partsOf(id)
    await editable({ actor, botId })
    if (!await rowOf({ botId, path })) throw new HttpError(404, MISSING)
    await save({ botId, path, body: patch.body })
    emit({ name: 'skill.updated', actor, target: { type: 'skill', id, agentId: botId } })
    return skillService.get({ actor, id })
  },

  async delete({ actor, id }: { actor: Caller; id: string }): Promise<{ id: string; object: 'skill'; deleted: true }> {
    const skill = await skillService.get({ actor, id })
    await editable({ actor, botId: skill.agentId })
    await skillService.forget({ botId: skill.agentId, path: skill.path, actor })
    return { id, object: 'skill', deleted: true }
  },

  async learn({ botId, path, body }: { botId: string; path: string; body: string }): Promise<string> {
    if (!SKILL_PATH.test(path)) throw new HttpError(400, 'A skill\'s path is one to three folder names of letters, digits, dots, dashes or underscores, like research/arxiv.', { param: 'path' })
    const row = await rowOf({ botId, path })
    if (row?.built_in) throw new HttpError(400, `${path} is a built-in skill. Save yours under another name.`, { param: 'path' })
    const learned = await skillService.learned(botId)
    const twin = row ? undefined : (await rowsOf(botId)).find((each) => !each.built_in && namesOf({ path: each.path, body: each.body }).some((a) => namesOf({ path, body }).some((b) => alike(a, b))))
    if (twin) throw new HttpError(400, `You already have a skill like this, ${twin.path}. Update that one instead of saving a new one.`, { param: 'path' })
    if (!row && learned.length >= LEARNED_LIMIT) throw new HttpError(400, `You already keep ${LEARNED_LIMIT} skills, the most allowed. Update one of them, or delete one with delete_skill first:\n${learned.join('\n')}`, { param: 'path' })
    await save({ botId, path, body })
    emit({ name: 'skill.updated', target: { type: 'skill', id: idOf({ botId, path }), agentId: botId } })
    return path
  },

  async forget({ botId, path, actor }: { botId: string; path: string; actor?: Caller }): Promise<void> {
    const row = await rowOf({ botId, path })
    if (!row) throw new HttpError(404, MISSING)
    if (row.built_in) throw new HttpError(400, 'Built-in skills come with OpenHut and can\'t be deleted. Only skills the bot learned can.')
    await bot.content.remove(botId, [{ kind: 'skill', name: path }])
    await db.deleteFrom('agent_skill').where('agent_id', '=', botId).where('path', '=', path).execute()
    emit({ name: 'skill.deleted', actor, target: { type: 'skill', id: idOf({ botId, path }), agentId: botId } })
  },

  async learned(botId: string): Promise<string[]> {
    return (await rowsOf(botId)).filter((row) => !row.built_in).map((row) => {
      const description = fieldOf({ head: row.body, field: 'description' })
      return `- ${row.path}${description ? `: ${description}` : ''}`
    })
  },

  async read({ botId, name }: { botId: string; name: string }): Promise<string | undefined> {
    const wanted = name.trim().toLowerCase()
    const rows = await rowsOf(botId)
    const row = rows.find((each) => each.path.toLowerCase() === wanted) ?? rows.find((each) => skillOf({ row: each, body: null }).name.toLowerCase() === wanted)
    return row?.body
  },

  async sync(botId: string): Promise<void> {
    const found = await bot.content.list(botId).catch((err: unknown) => {
      log.info({ event: 'skills.sync_skipped', agent: botId, error: messageOf(err) })
      return undefined
    })
    if (!found) return
    const bundled = new Set(found.bundled.split('\n').map((line) => line.split(':')[0]).filter(Boolean))
    const known = new Map((await rowsOf(botId)).map((row) => [row.path, row]))
    let changed = false
    for (const { name: path, head } of found.items) {
      const row = known.get(path)
      known.delete(path)
      if (row?.edited) continue
      const builtIn = bundled.has(fieldOf({ head, field: 'name' }) || (path.split('/').at(-1) ?? path)) || bundled.has(path.split('/').at(-1) ?? path)
      if (row && row.built_in === builtIn && unchanged({ body: row.body, head })) continue
      const body = (await bot.content.read(botId, { kind: 'skill', name: path }).catch(() => null))?.toString('utf8')
      if (body === undefined) continue
      await put({ botId, path, body, builtIn, edited: false })
      changed ||= row?.body !== body || row.built_in !== builtIn
    }
    const gone = [...known.values()].filter((row) => !row.edited)
    // Built-in rows mirror the computer's image, so one it no longer ships goes; a learned skill lives here and is written back.
    const dropped = gone.filter((row) => row.built_in).map((row) => row.path)
    const restored = gone.filter((row) => !row.built_in).map((row) => row.path)
    if (dropped.length) await db.deleteFrom('agent_skill').where('agent_id', '=', botId).where('path', 'in', dropped).execute()
    if (changed || dropped.length) emit({ name: 'skill.updated', target: { type: 'skill', id: idOf({ botId, path: '' }), agentId: botId } })
    if (restored.length) await db.updateTable('agent_skill').set({ edited: true }).where('agent_id', '=', botId).where('path', 'in', restored).execute()
    await skillService.push(botId)
  },

  async push(botId: string): Promise<void> {
    for (const row of (await rowsOf(botId)).filter((each) => each.edited)) {
      try {
        await bot.content.write({ id: botId, ref: { kind: 'skill', name: row.path }, body: row.body, create: true })
        await db.updateTable('agent_skill').set({ edited: false }).where('agent_id', '=', botId).where('path', '=', row.path).where('body', '=', row.body).execute()
      } catch (err) {
        log.info({ event: 'skills.push_waits', agent: botId, path: row.path, error: messageOf(err) })
        return
      }
    }
  },
}

async function save({ botId, path, body }: { botId: string; path: string; body: string }): Promise<void> {
  await put({ botId, path, body, builtIn: (await rowOf({ botId, path }))?.built_in ?? false, edited: true })
  await skillService.push(botId)
}

async function put({ botId, path, body, builtIn, edited }: { botId: string; path: string; body: string; builtIn: boolean; edited: boolean }): Promise<void> {
  await db.insertInto('agent_skill').values({ agent_id: botId, path, body, built_in: builtIn, edited })
    .onConflict((conflict) => conflict.columns(['agent_id', 'path']).doUpdateSet({ body, built_in: builtIn, edited, updated_at: sql`now()` })).execute()
}

const rowsOf = (botId: string): Promise<Row[]> => db.selectFrom('agent_skill').select(['agent_id', 'path', 'body', 'built_in', 'edited']).where('agent_id', '=', botId).orderBy('path').execute()

const rowOf = ({ botId, path }: { botId: string; path: string }): Promise<Row | undefined> =>
  db.selectFrom('agent_skill').select(['agent_id', 'path', 'body', 'built_in', 'edited']).where('agent_id', '=', botId).where('path', '=', path).executeTakeFirst()

const idOf = ({ botId, path }: { botId: string; path: string }): string => `${botId}${SEPARATOR}${path.replaceAll('/', SEPARATOR)}`

function unchanged({ body, head }: { body: string; head: string }): boolean {
  return Buffer.byteLength(body) < HEAD_BYTES ? body === head : body.startsWith(head.slice(0, -4))
}

async function editable({ actor, botId }: { actor: Caller; botId: string }): Promise<BotFacts> {
  const facts = await botService.find({ id: botId })
  if (!mayEdit({ facts, actor })) throw new HttpError(403, `Only ${facts.owner} or an admin can change ${facts.value.name}'s skills.`)
  return facts
}

function partsOf(id: string): { agentId: string; path: string } {
  const match = SKILL_ID.exec(id)
  if (!match) throw new HttpError(404, MISSING)
  return { agentId: match[1], path: match[2].replaceAll(SEPARATOR, '/') }
}

function skillOf({ row, body }: { row: Row; body: string | null }): Skill {
  const folder = row.path.split('/').at(-1) ?? row.path
  return {
    id: idOf({ botId: row.agent_id, path: row.path }), object: 'skill', agentId: row.agent_id, path: row.path,
    name: fieldOf({ head: row.body, field: 'name' }) || folder, description: fieldOf({ head: row.body, field: 'description' }), builtIn: row.built_in, body,
  }
}

function namesOf({ path, body }: { path: string; body: string }): string[] {
  return [path.split('/').at(-1) ?? path, fieldOf({ head: body, field: 'name' })].map((name) => name.toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean)
}

function alike(a: string, b: string): boolean {
  const shorter = Math.min(a.length, b.length)
  let same = 0
  while (same < shorter && a[same] === b[same]) same++
  return a === b || (shorter >= 4 && same >= shorter * 0.8)
}

function fieldOf({ head, field }: { head: string; field: string }): string {
  if (!head.startsWith('---')) return ''
  const block = head.slice(3).split(/\r?\n---/)[0]
  const value = new RegExp(`^${field}:[ \\t]*(.*)$`, 'm').exec(block)?.[1].trim() ?? ''
  return value.replace(/^(["'])(.*)\1$/, '$2').slice(0, 300)
}
