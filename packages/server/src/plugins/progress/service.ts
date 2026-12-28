import type { Selectable } from 'kysely'
import type { Checks, PrState, ProgressState, Step } from '@openhut/common/threads/progress.ts'
import { main } from '../inbox/main.ts'
import { inbox } from '../inbox/inbox.ts'
import { botService } from '../../server/bots/bot-service.ts'
import { Origin } from '../inbox/routines.ts'
import { db } from '../../server/platform/db.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import { emit, log } from '../../server/platform/events.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { teamService } from '../../server/team/team-service.ts'
import { MAIN_KEY, threadService } from '../../server/threads/thread-service.ts'

const MAX_LISTED = 50
const MAX_LINKS = 20
const DAY_MS = 86_400_000
const ISSUE_URL = /^https:\/\/linear\.app\/([\w-]+)\/issue\/([a-z][a-z0-9]*-\d+)(?:[/?#].*)?$/i
const ISSUE_IN = /https:\/\/linear\.app\/[\w-]+\/issue\/[a-z][a-z0-9]*-\d+/i
const PR_URL = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)\/?(?:[?#].*)?$/i
const NO_THREAD = 'This chat can\'t hold progress. Call update_thread from the OpenHut chat the work is in.'

export const STATE_NAMES: Record<ProgressState, string> = { working: 'Working', needs_you: 'Waiting for input', blocked: 'Paused', in_review: 'In review', done: 'Done' }
export const PR_FAILS = 30
export const FRESH_POLL_MS = 2 * 60_000
export const OLD_POLL_MS = 15 * 60_000

type ThreadRow = Selectable<Database['thread']>
type LinkRow = Selectable<Database['thread_link']>
export type PrCheck = { state: PrState; title?: string | null; checks?: Checks; head?: string | null; etag?: string | null; mergedAt?: string | null }
type Change = { state?: 'working' | 'blocked' | 'needs_you' | 'done'; waiting_on?: string; owner?: string; title?: string; steps?: Step[]; pr?: string; issue?: string }

export function ownerOf({ people, said }: { people: { name: string; email: string }[]; said: string }): string | null {
  const want = said.trim().toLowerCase()
  if (!want) return null
  const found = people.filter((person) => [person.email, person.name, person.name.split(' ')[0]].some((name) => name?.toLowerCase() === want))
  if (found.length === 1 && found[0]) return found[0].email.toLowerCase()
  const names = people.map((person) => person.name).join(', ')
  throw new HttpError(400, found.length ? `More than one teammate is "${said}". Pass their email.` : `No teammate is "${said}". Pass one of: ${names}.`, { param: 'owner' })
}

export function parsePr(url: string): { url: string; repo: string; number: number } {
  const match = PR_URL.exec(url.trim())
  if (!match) throw new HttpError(400, `${url} isn't a pull request link. Send one like https://github.com/acme/app/pull/42.`, { param: 'pr' })
  const repo = match[1]!.toLowerCase()
  const number = Number(match[2])
  return { url: `https://github.com/${repo}/pull/${number}`, repo, number }
}

export function parseIssue(url: string): { url: string; key: string } {
  const match = ISSUE_URL.exec(url.trim())
  if (!match) throw new HttpError(400, `${url} isn't a Linear issue link. Send one like https://linear.app/acme/issue/AP-123.`, { param: 'issue' })
  const key = match[2]!.toUpperCase()
  return { url: `https://linear.app/${match[1]!.toLowerCase()}/issue/${key}`, key }
}

export function issueIn(text: string): { url: string; key: string; title?: string; state?: string } | undefined {
  const found = ISSUE_IN.exec(text)?.[0]
  if (!found) return undefined
  const body = (() => { try { return JSON.parse(text) as unknown } catch { return undefined } })()
  const fields = body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {}
  const named = (value: unknown): string | undefined => {
    if (typeof value === 'string') return value.trim().slice(0, 300) || undefined
    return value && typeof value === 'object' && 'name' in value ? named((value as { name: unknown }).name) : undefined
  }
  const title = named(fields.title)
  const state = named(fields.status) ?? named(fields.state)
  return { ...parseIssue(found), ...title && { title }, ...state && { state } }
}

export function settle(prs: Pick<LinkRow, 'number' | 'state'>[]): { state: ProgressState; waitingOn: string | null } | undefined {
  if (!prs.length) return undefined
  if (prs.some((pr) => pr.state === 'open')) return { state: 'in_review', waitingOn: null }
  if (prs.every((pr) => pr.state === 'merged' || pr.state === 'closed')) return { state: 'done', waitingOn: null }
  if (prs.some((pr) => pr.state === 'merged')) return { state: 'done', waitingOn: null }
  const last = [...prs].sort((a, b) => (b.number ?? 0) - (a.number ?? 0))[0]!
  return { state: 'needs_you', waitingOn: `#${last.number} can't be found on GitHub anymore` }
}

const changed = (row: Pick<ThreadRow, 'id' | 'agent_id'>): void => emit({ name: 'thread.updated', target: { type: 'thread', id: row.id, agentId: row.agent_id } })

async function move({ row, state, waitingOn = null }: { row: ThreadRow; state: ProgressState; waitingOn?: string | null }): Promise<ThreadRow> {
  const waiting = state === 'needs_you' || state === 'blocked' ? waitingOn : null
  if (row.progress_state === state && row.waiting_on === waiting) return row
  if (state === 'needs_you') await db.updateTable('thread_member').set({ snoozed_until: null }).where('thread_id', '=', row.id).where('snoozed_until', 'is not', null).execute()
  return db.updateTable('thread').set({ progress_state: state, waiting_on: waiting, progress_at: new Date() }).where('id', '=', row.id).returningAll().executeTakeFirstOrThrow()
}

async function rowOf({ botId, id }: { botId: string; id: string }): Promise<ThreadRow | undefined> {
  if (id === botId) return threadService.mainProgress(botId)
  return db.selectFrom('thread').selectAll().where('id', '=', id).executeTakeFirst()
}

async function threadOf({ botId, origin }: { botId: string; origin: unknown }): Promise<ThreadRow> {
  const parsed = Origin.safeParse(origin).data
  const id = parsed ? await threadService.threadOfOrigin({ botId, origin: parsed }) : undefined
  const row = id ? await rowOf({ botId, id }) : undefined
  if (!row) throw new HttpError(409, NO_THREAD)
  return row
}

const turnThread = ({ botId, threadId }: { botId: string; threadId?: string }): Promise<ThreadRow | undefined> =>
  threadId ? rowOf({ botId, id: threadId }) : Promise.resolve(undefined)

const prsOf = (threadId: string): Promise<LinkRow[]> => db.selectFrom('thread_link').selectAll().where('thread_id', '=', threadId).where('kind', '=', 'pr').execute()

async function link({ row, url }: { row: ThreadRow; url: string }): Promise<{ row: ThreadRow; number: number }> {
  const pr = parsePr(url)
  await room(row.id)
  await db.insertInto('thread_link').values({ thread_id: row.id, url: pr.url, kind: 'pr', label: `#${pr.number}`, repo: pr.repo, number: pr.number, state: 'open' })
    .onConflict((conflict) => conflict.columns(['thread_id', 'url']).doNothing()).execute()
  const outcome = settle(await prsOf(row.id))
  return { row: outcome ? await move({ row, state: outcome.state, waitingOn: outcome.waitingOn }) : row, number: pr.number }
}

async function linkIssue({ row, url, title, state }: { row: ThreadRow; url: string; title?: string; state?: string }): Promise<string> {
  const issue = parseIssue(url)
  await room(row.id)
  const fields = { ...title && { title }, ...state && { state } }
  await db.insertInto('thread_link').values({ thread_id: row.id, url: issue.url, kind: 'issue', label: issue.key, ...fields })
    .onConflict((conflict) => conflict.columns(['thread_id', 'url']).doUpdateSet(fields.title || fields.state ? fields : { label: issue.key })).execute()
  return issue.key
}

async function fresh(row: ThreadRow): Promise<ThreadRow> {
  await db.deleteFrom('thread_link').where('thread_id', '=', row.id).execute()
  const bot = await db.selectFrom('agent').select('name').where('id', '=', row.agent_id).executeTakeFirstOrThrow()
  return db.updateTable('thread').set({ title: bot.name, steps: JSON.stringify([]), owner: null, waiting_on: null, progress_state: null }).where('id', '=', row.id).returningAll().executeTakeFirstOrThrow()
}

async function room(threadId: string): Promise<void> {
  const count = await db.selectFrom('thread_link').select((eb) => eb.fn.countAll<number>().as('n')).where('thread_id', '=', threadId).executeTakeFirstOrThrow()
  if (Number(count.n) >= MAX_LINKS) throw new HttpError(400, `A thread holds at most ${MAX_LINKS} links. Start a new thread for this work.`)
}

async function tellBot({ row, text }: { row: ThreadRow; text: string }): Promise<void> {
  const ref = 'progress:' + row.id
  const at = new Date(row.progress_at ?? Date.now())
  if (await main.owns(row.agent_id, row.id)) {
    await main.receive({ kind: 'progress', botId: row.agent_id, taskId: row.id, ref, at, text: row.title + ' — ' + text })
    return
  }
  const said = [{ ref, at, author: 'OpenHut', text, meta: { wake: true } }]
  await inbox.receive({ botId: row.agent_id, where: row.id, said }).catch((err: unknown) => log.warn({ event: 'progress.tell_failed', thread: row.id, error: messageOf(err) }))
}

export const progressService = {
  async update({ botId, origin, state, waiting_on, owner, title, steps, pr, issue }: { botId: string; origin: unknown } & Change): Promise<string> {
    if ((state === 'needs_you' || state === 'blocked') && !waiting_on?.trim()) throw new HttpError(400, 'Say what you wait on in waiting_on, like "Mo to pick a launch date".', { param: 'waiting_on' })
    if (pr) parsePr(pr)
    if (issue) parseIssue(issue)
    const owned = owner === undefined ? undefined : ownerOf({ people: await teamService.listPeople(), said: owner })
    const turn = await threadService.turnOf({ botId, origin })
    const task = turn?.threadId === botId && turn.askedId ? await threadService.threadFor({ botId, origin, title: title || 'Task' }) : undefined
    let row = task ? await db.selectFrom('thread').selectAll().where('id', '=', task).executeTakeFirstOrThrow() : await threadOf({ botId, origin })
    if (row.key === MAIN_KEY && row.progress_state === 'done' && state !== 'done') row = await fresh(row)
    if (title?.trim() || steps || owned !== undefined) {
      row = await db.updateTable('thread').set({ ...title?.trim() && { title: title.trim(), title_by: 'person' as const }, ...steps && { steps: JSON.stringify(steps) }, ...owned !== undefined && { owner: owned }, progress_at: new Date() })
        .where('id', '=', row.id).returningAll().executeTakeFirstOrThrow()
    }
    if (state) row = await move({ row, state, waitingOn: waiting_on?.trim() ?? null })
    else if (!row.progress_state) row = await move({ row, state: 'working' })
    const linked = pr ? await link({ row, url: pr }) : undefined
    row = linked?.row ?? row
    const key = issue ? await linkIssue({ row, url: issue }) : undefined
    changed(row)
    const where = row.progress_state === 'needs_you' ? `is waiting for input: ${row.waiting_on}` : `is ${STATE_NAMES[row.progress_state ?? 'working']}`
    return `${linked ? `Linked #${linked.number}. ` : ''}${key ? `Linked ${key}. ` : ''}"${row.title}" ${where}.`
  },

  async opened({ botId, threadId, text }: { botId: string; threadId?: string; text: string }): Promise<string | undefined> {
    const found = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/i.exec(text)?.[0]
    if (!found) return undefined
    const pr = parsePr(found)
    const known = await db.selectFrom('thread_link').innerJoin('thread', 'thread.id', 'thread_link.thread_id').select('thread.id').where('thread.agent_id', '=', botId).where('thread_link.url', '=', pr.url).executeTakeFirst()
    if (known) return undefined
    const row = await turnThread({ botId, threadId })
    if (!row) return `OpenHut: #${pr.number} isn't on a thread yet. Pass ${pr.url} as pr to update_thread in the thread it belongs to.`
    const linked = await link({ row, url: pr.url })
    changed(linked.row)
    return `OpenHut linked #${pr.number} to this thread, now ${STATE_NAMES[linked.row.progress_state ?? 'working']}.`
  },

  async merged({ botId, args }: { botId: string; args: Record<string, unknown> }): Promise<string | undefined> {
    const number = Number(args.pullNumber ?? args.pull_number)
    if (typeof args.owner !== 'string' || typeof args.repo !== 'string' || !Number.isInteger(number)) return undefined
    return seen({ botId, url: `https://github.com/${args.owner}/${args.repo}/pull/${number}`, next: { state: 'merged', mergedAt: new Date().toISOString() } })
  },

  async prRead({ botId, text }: { botId: string; text: string }): Promise<string | undefined> {
    const body = (() => { try { return JSON.parse(text) as unknown } catch { return undefined } })()
    const pull = body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {}
    if (typeof pull.html_url !== 'string' || !PR_URL.test(pull.html_url)) return undefined
    const mergedAt = typeof pull.merged_at === 'string' ? pull.merged_at : null
    const state = pull.merged === true || mergedAt ? 'merged' : pull.state === 'closed' ? 'closed' : pull.state === 'open' ? 'open' : undefined
    if (!state) return undefined
    return seen({ botId, url: pull.html_url, next: { state, ...typeof pull.title === 'string' && { title: pull.title.slice(0, 300) }, ...mergedAt && { mergedAt } } })
  },

  async issued({ botId, threadId, tool, text }: { botId: string; threadId?: string; tool: string; text: string }): Promise<string | undefined> {
    const found = issueIn(text)
    if (!found) return undefined
    const known = await db.selectFrom('thread_link').innerJoin('thread', 'thread.id', 'thread_link.thread_id').select(['thread.id', 'thread.agent_id', 'thread_link.title', 'thread_link.state'])
      .where('thread.agent_id', '=', botId).where('thread_link.url', '=', found.url).execute()
    if (known.length) {
      const fresh = { ...found.title && { title: found.title }, ...found.state && { state: found.state } }
      const stale = known.filter((each) => (fresh.title && fresh.title !== each.title) || (fresh.state && fresh.state !== each.state))
      if (stale.length) await db.updateTable('thread_link').set(fresh).where('url', '=', found.url).where('thread_id', 'in', stale.map((each) => each.id)).execute()
      for (const each of stale) changed({ id: each.id, agent_id: each.agent_id })
      return undefined
    }
    if (!/^(create|update|save)_issue$/.test(tool)) return undefined
    const row = await turnThread({ botId, threadId })
    if (!row) return `OpenHut: ${found.key} isn't on a thread yet. If it belongs to one, pass ${found.url} as issue to update_thread there.`
    await linkIssue({ row, url: found.url, title: found.title, state: found.state })
    changed(row)
    return `OpenHut linked ${found.key} to this thread.`
  },

  async list({ botId, state, bot }: { botId: string; state?: ProgressState; bot?: string }): Promise<string> {
    const only = bot === undefined ? undefined : await botService.named({ from: botId, name: bot })
    let query = db.selectFrom('thread').selectAll().where('progress_state', 'is not', null)
      .where('id', 'not in', db.selectFrom('delegation').select('thread_id').where('coder', 'is not', null))
    if (only) query = query.where('agent_id', '=', only.id)
    query = state ? query.where('progress_state', '=', state) : query.where('progress_state', '!=', 'done')
    const rows = await query.orderBy('progress_at', 'desc').limit(MAX_LISTED + 1).execute()
    const whose = only ? `${only.id === botId ? 'You have' : `${only.name} has`}` : 'Nobody has'
    if (!rows.length) return state ? `${whose} no threads in ${STATE_NAMES[state]}.` : `${whose} open work.`
    const names = new Map((await db.selectFrom('agent').select(['id', 'name']).execute()).map((row) => [row.id, row.name]))
    const links = await db.selectFrom('thread_link').select(['thread_id', 'label', 'state']).where('thread_id', 'in', rows.map((row) => row.id)).execute()
    const lines = rows.slice(0, MAX_LISTED).map((row) => {
      const linked = links.filter((each) => each.thread_id === row.id).map((each) => `${each.label}${each.state ? ` ${each.state}` : ''}`).join(', ')
      return [row.id, row.agent_id === botId ? 'yours' : names.get(row.agent_id), STATE_NAMES[row.progress_state ?? 'working'], row.title, row.waiting_on && `waits on ${row.waiting_on}`, linked].filter(Boolean).join(' · ')
    })
    return rows.length > MAX_LISTED ? [...lines, `Only the ${MAX_LISTED} most recently changed are shown.`].join('\n') : lines.join('\n')
  },

  async watched({ now = Date.now() }: { now?: number } = {}): Promise<(LinkRow & { agent_id: string })[]> {
    return db.selectFrom('thread_link').innerJoin('thread', 'thread.id', 'thread_link.thread_id').selectAll('thread_link').select('thread.agent_id')
      .where('thread_link.kind', '=', 'pr').where('thread_link.state', '=', 'open').where('thread_link.fails', '<', PR_FAILS)
      .where((eb) => eb.or([
        eb('thread_link.checked_at', 'is', null),
        eb.and([eb('thread_link.created_at', '>', new Date(now - DAY_MS)), eb('thread_link.checked_at', '<=', new Date(now - FRESH_POLL_MS))]),
        eb('thread_link.checked_at', '<=', new Date(now - OLD_POLL_MS)),
      ]))
      .orderBy('thread_link.checked_at', (ob) => ob.asc().nullsFirst()).execute()
  },

  async failed({ threadId, url, terminal }: { threadId: string; url: string; terminal: boolean }): Promise<number> {
    const row = await db.updateTable('thread_link').set((eb) => ({ fails: terminal ? PR_FAILS : eb('fails', '+', 1), checked_at: new Date() }))
      .where('thread_id', '=', threadId).where('url', '=', url).returning('fails').executeTakeFirst()
    return row?.fails ?? 0
  },

  async checked({ threadId, url, next }: { threadId: string; url: string; next: PrCheck }): Promise<{ from: ProgressState | null; to: ProgressState } | undefined> {
    const before = await db.selectFrom('thread_link').selectAll().where('thread_id', '=', threadId).where('url', '=', url).executeTakeFirst()
    if (!before) return undefined
    await db.updateTable('thread_link').set({
      state: next.state, fails: 0, checked_at: new Date(),
      ...next.title !== undefined && { title: next.title }, ...next.checks !== undefined && { checks: next.checks },
      ...next.head !== undefined && { head: next.head }, ...next.etag !== undefined && { etag: next.etag }, ...next.mergedAt !== undefined && { merged_at: next.mergedAt },
    }).where('thread_id', '=', threadId).where('url', '=', url).execute()
    const row = await db.selectFrom('thread').selectAll().where('id', '=', threadId).executeTakeFirstOrThrow()
    if (before.state !== next.state || (next.checks !== undefined && next.checks !== before.checks) || (next.title !== undefined && next.title !== before.title)) changed(row)
    if (before.state === next.state || row.progress_state === 'done') return undefined
    const outcome = settle(await prsOf(threadId))
    if (!outcome || outcome.state === row.progress_state || (row.progress_state !== 'in_review' && outcome.state !== 'done')) return undefined
    const updated = await move({ row, state: outcome.state, waitingOn: outcome.waitingOn })
    changed(row)
    if (outcome.state === 'needs_you') await tellBot({ row: updated, text: `${outcome.waitingOn}. Look into it and report what needs attention.` })
    if (outcome.state === 'done' && row.channel === 'web' && !row.place) await tellBot({ row: updated, text: `All tracked pull requests are closed or merged. ${url} is ${next.state}. Verify the result and report it here.` })
    log.info({ event: 'progress.pr_moved', agent: row.agent_id, thread: threadId, repo: before.repo, from: row.progress_state, to: outcome.state })
    return { from: row.progress_state, to: outcome.state }
  },
}

async function seen({ botId, url, next }: { botId: string; url: string; next: PrCheck }): Promise<string | undefined> {
  const pr = parsePr(url)
  const rows = await db.selectFrom('thread_link').innerJoin('thread', 'thread.id', 'thread_link.thread_id').select(['thread.id', 'thread.title', 'thread_link.state'])
    .where('thread.agent_id', '=', botId).where('thread_link.url', '=', pr.url).execute()
  const moved: string[] = []
  for (const row of rows.filter((each) => each.state !== next.state)) {
    const outcome = await progressService.checked({ threadId: row.id, url: pr.url, next })
    if (outcome) moved.push(`"${row.title}" to ${STATE_NAMES[outcome.to]}`)
  }
  return moved.length ? `OpenHut moved ${moved.join(', ')}.` : undefined
}
