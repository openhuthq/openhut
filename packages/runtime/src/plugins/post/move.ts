import { AgentRecord } from '@openhut/common/agents/agent.ts'
import type { Place } from '@openhut/common/channels/channel.ts'
import { WEBHOOK_ORIGIN } from '../../server/inbox/inbox-service.ts'
import { elsewhere, routineService, type Origin } from '../../server/inbox/routines.ts'
import { db } from '../../server/platform/db.ts'
import { log } from '../../server/platform/events.ts'
import { recordsService } from '../../server/platform/records.ts'
import { HOME } from '../../server/team/home.ts'

const RULES_MOVED = 'notify_rules_moved'
const MAX = 20_000

export async function moveToInstructions(): Promise<void> {
  await moveNotifyRules()
  await movePlaces()
}

async function moveNotifyRules(): Promise<void> {
  if (await db.selectFrom('install_setting').select('name').where('name', '=', RULES_MOVED).executeTakeFirst()) return
  for (const row of await db.selectFrom('agent').select(['id', 'notify']).where('notify', 'is not', null).execute()) {
    const text = rulesText(row.notify)
    if (text) await addToInstructions({ agentId: row.id, text })
  }
  await db.insertInto('install_setting').values({ name: RULES_MOVED, value: new Date().toISOString() }).onConflict((conflict) => conflict.column('name').doNothing()).execute()
}

async function movePlaces(): Promise<void> {
  const rows = await db.selectFrom('inbox_source').selectAll().execute()
  for (const row of rows) {
    const away = await elsewhere(JSON.parse(row.origin) as Origin)
    if (!away) continue
    const place = nameOf(away)
    if (row.kind === 'schedule') {
      await routineService.moveToApp({ row, line: `Post your result in ${place} with post_message.` })
    } else {
      await addToInstructions({ agentId: row.agent_id, text: `When webhook "${row.name}" (${row.id}) is called, post your result in ${place} with post_message.` })
      await db.deleteFrom('inbox_thread').where('source_id', '=', row.id).execute()
      await db.updateTable('inbox_source').set({ origin: JSON.stringify(WEBHOOK_ORIGIN) }).where('id', '=', row.id).execute()
    }
    log.info({ event: 'post.place_moved', agent: row.agent_id, source: row.id })
  }
}

export function rulesText(stored: string | null): string {
  const parsed = stored ? JSON.parse(stored) as { default?: Place | null; rules?: string } : {}
  const usual = parsed.default ? `Your usual place to post is ${parsed.default.chat_name || parsed.default.chat_id}: post_message posts there when you leave place out.` : ''
  const rules = parsed.rules?.trim() ?? ''
  return usual || rules ? ['## Where to post', usual, rules].filter(Boolean).join('\n') : ''
}

function nameOf(name: string): string {
  return name.startsWith('#') || name.includes(' ') ? name : `#${name}`
}

async function addToInstructions({ agentId, text }: { agentId: string; text: string }): Promise<void> {
  const agent = await db.selectFrom('agent').select('workspace').where('id', '=', agentId).executeTakeFirst()
  const held = agent && await recordsService.get({ collection: 'agent', workspace: agent.workspace ?? HOME, id: agentId })
  const value = held && AgentRecord.safeParse(held.value).data
  if (!held || !value || value.instructions.includes(text)) return
  const instructions = `${value.instructions.trimEnd()}\n\n${text}`
  if (instructions.length > MAX) return log.warn({ event: 'post.instructions_full', agent: agentId })
  await recordsService.put({ collection: 'agent', id: agentId, workspace: held.workspace, parent: held.parent, personal: !!held.personal, value: { ...value, instructions } })
}
