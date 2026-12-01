import * as z from 'zod'
import { replyText } from '@openhut/common/threads/reply.ts'
import type { ChatMessage } from '@openhut/common/threads/thread.ts'
import { defineTool } from '../../core/plugin.ts'
import { inbox } from '../../server/inbox/inbox.ts'
import { timeOfId, type Origin } from '../../server/inbox/routines.ts'
import { db } from '../../server/platform/db.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { settings } from '../../server/platform/settings.ts'
import { HOME } from '../../server/team/home.ts'
import { threadService } from '../../server/threads/thread-service.ts'

const DAY_MS = 86_400_000
const MAX_LINES = 100
const LINE_MAX = 200

type Line = { at: number; text: string }
type Said = { id: string; message: ChatMessage }

export const teamActivity = defineTool({
  description: 'Read what your team\'s agents did lately, newest first, one line each: what they posted with post_message, their finished routine and webhook runs, and their task changes. Use it for a digest or a catch-up; for open work, also read list_tasks.',
  input: {
    since: z.string().max(40).optional().describe('ISO time to start from, like 2026-12-01T08:00:00+01:00. Leave out for the last 24 hours.'),
    agent: z.string().max(80).optional().describe('One agent\'s name, to see only its activity.'),
  },
  run: ({ since, agent }, { agent: me }) => activity({ agentId: me.id, since, name: agent }),
})

export async function activity({ agentId, since, name }: { agentId: string; since?: string; name?: string }): Promise<string> {
  const from = since ? new Date(since) : new Date(Date.now() - DAY_MS)
  if (Number.isNaN(from.getTime())) throw new HttpError(400, `${since} isn't a time. Use an ISO time like 2026-12-01T08:00:00+01:00.`)
  const rows = await db.selectFrom('agent').select(['id', 'name', 'shared', 'workspace']).orderBy('name').execute()
  const workspace = rows.find((row) => row.id === agentId)?.workspace ?? HOME
  const team = rows.filter((row) => (row.id === agentId || row.shared) && (row.workspace ?? HOME) === workspace)
  const picked = name ? team.filter((row) => row.name.toLowerCase() === name.replace(/^@/, '').trim().toLowerCase()) : team
  if (!picked.length) throw new HttpError(404, `There's no agent named ${name} on your team. Pick one of: ${team.map((row) => row.name).join(', ')}.`)
  const names = new Map(picked.map((row) => [row.id, row.name]))
  const ids = [...names.keys()]
  const lines = [...await posts({ ids, from, names }), ...await routines({ ids, from, names }), ...await webhooks({ ids, from, names }), ...await tasks({ ids, from, names })]
  const shown = lines.sort((a, b) => b.at - a.at).slice(0, MAX_LINES)
  const head = `Since ${timeOf(from.getTime())} (${settings.timeZone()}), newest first.`
  if (!shown.length) return `${head}\nNothing happened.`
  return [head, ...shown.map((line) => `- ${timeOf(line.at)} ${clip(line.text)}`), ...lines.length > MAX_LINES ? [`${lines.length - MAX_LINES} older lines left out. Pass a later since to see less.`] : []].join('\n')
}

async function posts({ ids, from, names }: { ids: string[]; from: Date; names: Map<string, string> }): Promise<Line[]> {
  const rows = await db.selectFrom('agent_post').selectAll().where('agent_id', 'in', ids).where('created_at', '>=', from).execute()
  return rows.map((row) => ({ at: new Date(row.created_at).getTime(), text: `${names.get(row.agent_id)} posted in ${row.place}${row.incident ? ` (incident "${row.incident}")` : ''}: ${row.text}` }))
}

async function routines({ ids, from, names }: { ids: string[]; from: Date; names: Map<string, string> }): Promise<Line[]> {
  const rows = await db.selectFrom('inbox_source').select(['id', 'agent_id', 'name', 'origin']).where('agent_id', 'in', ids).where('kind', '=', 'schedule').execute()
  const lines: Line[] = []
  for (const row of rows) {
    const where = await inbox.whereOf({ agentId: row.agent_id, origin: JSON.parse(row.origin) as Origin }).catch(() => undefined)
    if (typeof where !== 'string') continue
    const said = await threadService.messages(where).catch((): Said[] => [])
    for (const asked of said.filter((each) => each.message.role === 'user' && metaOf(each).routine === row.id && timeOfId(each.id) >= from.getTime())) {
      const reply = replyTo({ said, asked, agentId: row.agent_id })
      if (reply) lines.push({ at: timeOfId(reply.id), text: `${names.get(row.agent_id)} ran routine "${row.name}": ${reply.text}` })
    }
  }
  return lines
}

async function webhooks({ ids, from, names }: { ids: string[]; from: Date; names: Map<string, string> }): Promise<Line[]> {
  const rows = await db.selectFrom('inbox_item').innerJoin('inbox_source', 'inbox_source.id', 'inbox_item.source_id')
    .select(['inbox_item.agent_id', 'inbox_item.thread_id', 'inbox_item.message_id', 'inbox_source.name'])
    .where('inbox_item.agent_id', 'in', ids).where('inbox_item.created_at', '>=', from).where('inbox_item.message_id', 'is not', null).execute()
  const threads = new Map<string, Said[]>()
  const lines: Line[] = []
  for (const row of rows) {
    if (!row.thread_id || !row.message_id) continue
    if (!threads.has(row.thread_id)) threads.set(row.thread_id, await threadService.messages(row.thread_id).catch((): Said[] => []))
    const said = threads.get(row.thread_id) ?? []
    const asked = said.find((each) => each.id === row.message_id)
    const reply = asked && replyTo({ said, asked, agentId: row.agent_id })
    if (reply) lines.push({ at: timeOfId(reply.id), text: `${names.get(row.agent_id)} answered webhook "${row.name}": ${reply.text}` })
  }
  return lines
}

async function tasks({ ids, from, names }: { ids: string[]; from: Date; names: Map<string, string> }): Promise<Line[]> {
  const rows = await db.selectFrom('task_activity').innerJoin('task', 'task.id', 'task_activity.task_id')
    .select(['task.agent_id', 'task.title', 'task_activity.kind', 'task_activity.state', 'task_activity.text', 'task_activity.pr_number', 'task_activity.pr_event', 'task_activity.by_name', 'task_activity.created_at'])
    .where('task.agent_id', 'in', ids).where('task_activity.created_at', '>=', from).where('task_activity.kind', 'in', ['state', 'pr']).execute()
  return rows.map((row) => {
    const what = row.kind === 'pr' ? `PR #${row.pr_number} ${row.pr_event}` : `moved to ${row.state}${row.text ? ` (${row.text})` : ''}`
    return { at: new Date(row.created_at).getTime(), text: `${names.get(row.agent_id)}'s task "${row.title}": ${what}, by ${row.by_name}` }
  })
}

function replyTo({ said, asked, agentId }: { said: Said[]; asked: Said; agentId: string }): { id: string; text: string } | undefined {
  const reply = said.find((each) => each.message.role === 'assistant' && (metaOf(each).agentId ?? agentId) === agentId && String(metaOf(each).answered ?? each.id) >= asked.id)
  const text = reply && !metaOf(reply).silent ? replyText(reply.message.parts).trim() : ''
  return reply && text ? { id: reply.id, text } : undefined
}

const metaOf = (each: Said): Record<string, unknown> => (each.message.metadata ?? {}) as Record<string, unknown>

const clip = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > LINE_MAX ? `${line.slice(0, LINE_MAX - 1)}…` : line
}

const timeOf = (ms: number): string => new Date(ms).toLocaleString('en-US', { timeZone: settings.timeZone(), weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
