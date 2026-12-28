import { STATE_NAMES } from '../progress/service.ts'
import { replyText } from '@openhut/common/threads/reply.ts'
import type { ChatMessage } from '@openhut/common/threads/thread.ts'
import { isCoder } from '@openhut/common/bots/coder.ts'
import { nameOf } from '../coders/adapters.ts'
import { mainTurns } from '../../server/threads/main-work.ts'
import { sql } from 'kysely'
import { db } from '../../server/platform/db.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { settings } from '../../server/platform/settings.ts'

const DAY_MS = 86_400_000
const MAX_LINES = 100
const LINE_MAX = 200

type Line = { at: number; text: string }

export async function activity({ botId, since, name }: { botId: string; since?: string; name?: string }): Promise<string> {
  const from = since ? new Date(since) : new Date(Date.now() - DAY_MS)
  if (Number.isNaN(from.getTime())) throw new HttpError(400, `${since} isn't a time. Use an ISO time like 2026-12-01T08:00:00+01:00.`)
  const rows = await db.selectFrom('agent').select(['id', 'name', 'shared']).orderBy('name').execute()
  const team = rows.filter((row) => row.id === botId || row.shared)
  const picked = name ? team.filter((row) => row.name.toLowerCase() === name.replace(/^@/, '').trim().toLowerCase()) : team
  if (!picked.length) throw new HttpError(404, `There's no bot named ${name} on your team. Pick one of: ${team.map((row) => row.name).join(', ')}.`)
  const names = new Map(picked.map((row) => [row.id, row.name]))
  const ids = [...names.keys()]
  const lines = [...await posts({ ids, from, names }), ...await routines({ ids, from, names }), ...await webhooks({ ids, from, names }), ...await moved({ ids, from, names })]
  const shown = lines.sort((a, b) => b.at - a.at).slice(0, MAX_LINES)
  const running = await runningNow({ botId, ids, names })
  const head = `${running.length ? `Running now:\n${running.map((line) => `- ${clip(line.text)} Since ${timeOf(line.at)}.`).join('\n')}\n\n` : ''}Since ${timeOf(from.getTime())} (${settings.timeZone()}), newest first.`
  if (!shown.length) return `${head}\nNothing happened.`
  return [head, ...shown.map((line) => `- ${timeOf(line.at)} ${clip(line.text)}`), ...lines.length > MAX_LINES ? [`${lines.length - MAX_LINES} older lines left out. Pass a later since to see less.`] : []].join('\n')
}

async function runningNow({ botId, ids, names }: { botId: string; ids: string[]; names: Map<string, string> }): Promise<Line[]> {
  const runs = await db.selectFrom('delegation as d').innerJoin('thread as t', 't.id', 'd.thread_id').select(['d.lead_id', 'd.thread_id', 'd.coder', 'd.created_at', 't.title'])
    .where('d.lead_id', 'in', ids).where('d.status', '=', 'working').where((eb) => eb.or([eb('d.lead_id', '=', botId), eb('d.private_draft', '=', false)])).execute()
  const commands = await db.selectFrom('message').select(['thread_id', 'body', 'created_at']).where('thread_id', 'in', ids).where(sql<string>`body::json #>> '{metadata,state}'`, '=', 'running').execute()
  return [
    ...runs.map((row) => ({ at: new Date(row.created_at).getTime(), text: `${names.get(row.lead_id)}: ${row.coder && isCoder(row.coder) ? nameOf(row.coder) : 'a worker'} on "${row.title}" (${row.thread_id}).` })),
    ...commands.flatMap((row) => {
      const { doing, ref, privateDraft } = (JSON.parse(row.body) as ChatMessage).metadata as { doing?: string; ref?: string; privateDraft?: boolean }
      if (privateDraft && row.thread_id !== botId) return []
      return [{ at: new Date(row.created_at).getTime(), text: `${names.get(row.thread_id)}: a command in the background, ${doing ?? 'started earlier'} (${String(ref).replace('job:', '')}).` }]
    }),
  ].sort((a, b) => a.at - b.at)
}

async function posts({ ids, from, names }: { ids: string[]; from: Date; names: Map<string, string> }): Promise<Line[]> {
  const rows = await db.selectFrom('post').selectAll().where('agent_id', 'in', ids).where('created_at', '>=', from).execute()
  return rows.map((row) => ({ at: new Date(row.created_at).getTime(), text: `${names.get(row.agent_id)} posted in ${row.place}${row.incident ? ` (incident "${row.incident}")` : ''}: ${row.text}` }))
}

async function routines({ ids, from, names }: { ids: string[]; from: Date; names: Map<string, string> }): Promise<Line[]> {
  const rows = await db.selectFrom('routine').select(['id', 'agent_id', 'name']).where('agent_id', 'in', ids).execute()
  const lines: Line[] = []
  for (const row of rows) {
    for (const run of await mainTurns.routineRuns(row)) {
      const at = Date.parse(run.answeredAt ?? run.at)
      if (at >= from.getTime() && run.text) lines.push({ at, text: `${names.get(row.agent_id)} ran routine "${row.name}": ${run.text}` })
    }
  }
  return lines
}

async function webhooks({ ids, from, names }: { ids: string[]; from: Date; names: Map<string, string> }): Promise<Line[]> {
  // Fingerprints expire after a day. The grouped task and the review outlive them.
  const rows = await db.selectFrom('message as m')
    .innerJoin('thread as task', join => join.on('task.id', '=', sql<string>`coalesce(m.body::json #>> '{metadata,mainWork}', m.thread_id)`))
    .leftJoin('thread as saved', 'saved.id', 'm.thread_id')
    .select(['m.body', 'm.created_at', 'task.agent_id', sql<string>`task.origin::json ->> 'label'`.as('name')])
    .where('task.agent_id', 'in', ids).where('task.channel', '=', 'web').where('m.created_at', '>=', from)
    .where(sql<string>`task.origin::json ->> 'platform'`, '=', 'webhook')
    .where(sql<string>`m.body::json ->> 'role'`, '=', 'assistant')
    .where(eb => eb.or([
      eb('m.thread_id', '=', eb.ref('task.agent_id')),
      eb.and([eb('saved.agent_id', '=', eb.ref('task.agent_id')), eb('saved.key', 'like', 'main:%')]),
      eb.and([eb('m.thread_id', '=', eb.ref('task.id')), eb.exists(eb.selectFrom('message as call').select('call.id')
        .whereRef('call.thread_id', '=', 'task.id').where('call.id', '=', sql<string>`m.body::json #>> '{metadata,answered}'`)
        .where(sql<string>`call.body::json #>> '{metadata,call,webhookId}'`, 'is not', null))]),
    ])).execute()
  return rows.flatMap(row => {
    const message = JSON.parse(row.body) as ChatMessage
    const meta = message.metadata as { agentId?: string; silent?: boolean; privateDraft?: boolean } | undefined
    if (meta?.silent || meta?.privateDraft || (meta?.agentId && meta.agentId !== row.agent_id)) return []
    const text = replyText(message.parts).trim()
    return text ? [{ at: row.created_at.getTime(), text: `${names.get(row.agent_id)} answered webhook "${row.name}": ${text}` }] : []
  })
}

async function moved({ ids, from, names }: { ids: string[]; from: Date; names: Map<string, string> }): Promise<Line[]> {
  const rows = await db.selectFrom('thread').select(['id', 'agent_id', 'title', 'progress_state', 'waiting_on', 'progress_at'])
    .where('agent_id', 'in', ids).where('progress_at', '>=', from).where('progress_state', 'is not', null).execute()
  return rows.map((row) => ({ at: new Date(row.progress_at ?? from).getTime(), text: `${names.get(row.agent_id)}'s thread ${row.id} "${row.title}": ${STATE_NAMES[row.progress_state ?? 'working']}${row.waiting_on ? ` (${row.waiting_on})` : ''}` }))
}

const clip = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > LINE_MAX ? `${line.slice(0, LINE_MAX - 1)}…` : line
}

const timeOf = (ms: number): string => new Date(ms).toLocaleString('en-US', { timeZone: settings.timeZone(), weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
