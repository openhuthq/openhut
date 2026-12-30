import type { ChatMessage } from '@openhut/common/threads/thread.ts'
import { db } from '../platform/db.ts'
import { orgScope } from '../platform/org-scope.ts'
import { settings } from '../platform/settings.ts'
import { teamName } from './team-name.ts'

// One JSON file, written as it is read. Every column is named here, so a new one, like a key, stays out until someone adds it.
export const exportService = {
  file: (): AsyncGenerator<string> => write(orgScope.current()),
}

async function* write(org: string): AsyncGenerator<string> {
  const { chats, ...rest } = await orgScope.run(org, everything)
  yield `${JSON.stringify({ exportedAt: new Date(), ...rest }, null, 1).slice(0, -2)},\n "chats": [`
  for (const [i, chat] of chats.entries()) {
    const rows = await orgScope.run(org, () => db.selectFrom('message').select(['id', 'body', 'created_at']).where('thread_id', '=', chat.id).orderBy('id').execute())
    yield `${i ? ',' : ''}\n  ${JSON.stringify({ ...chat, messages: rows.flatMap(said) })}`
  }
  yield '\n ]\n}\n'
}

async function everything() {
  const [name, people, bots, skills, notes, memory, routines, webhooks, connections, channels, templates, chats] = await Promise.all([
    teamName(),
    db.selectFrom('member').innerJoin('account', 'account.id', 'member.account_id').select(['member.id', 'account.email', 'account.name', 'member.role', 'member.created_at']).where('member.removed_at', 'is', null).execute(),
    db.selectFrom('agent').select(['id', 'name', 'owner_id', 'summary', 'instructions', 'soul', 'model', 'fallback_model', 'effort', 'shared', 'created_at']).execute(),
    db.selectFrom('agent_skill').select(['agent_id', 'path', 'body', 'updated_at']).where('built_in', '=', false).execute(),
    db.selectFrom('memory').select(['agent_id', 'entries', 'updated_at']).execute(),
    db.selectFrom('memory_page').select(['id', 'topic', 'title', 'body', 'links']).where('redirect', 'is', null).execute(),
    db.selectFrom('routine').select(['id', 'agent_id', 'name', 'plan', 'at', 'cron', 'zone', 'until', 'created_at']).execute(),
    db.selectFrom('webhook').select(['id', 'agent_id', 'name', 'filter', 'created_at']).execute(),
    db.selectFrom('connection').select(['id', 'kind', 'name', 'account', 'owner_id', 'everyone', 'created_at']).execute(),
    db.selectFrom('channel').select(['id', 'agent_id', 'kind', 'account', 'created_at']).execute(),
    db.selectFrom('template').select(['id', 'name', 'summary', 'instructions', 'connections', 'created_at']).execute(),
    db.selectFrom('thread').select(['id', 'agent_id', 'root_id', 'title', 'channel', 'created_at']).orderBy('created_at').execute(),
  ])
  const saved = new Set(chats.map((chat) => chat.id))
  const main = bots.filter((bot) => !saved.has(bot.id)).map((bot) => ({ id: bot.id, agent_id: bot.id, title: bot.name, channel: 'web', created_at: bot.created_at }))
  return { team: { name, timeZone: settings.timeZone() }, people, bots, skills, notes, memory, routines, webhooks, connections, channels, templates, chats: [...main, ...chats] }
}

function said({ id, body, created_at }: { id: string; body: string; created_at: Date }) {
  const { role, parts, metadata } = JSON.parse(body) as ChatMessage & { metadata?: { author?: string; agentId?: string; silent?: boolean } }
  const text = parts.flatMap((part) => part.type === 'text' && typeof part.text === 'string' && part.text.trim() ? [part.text] : []).join('\n\n')
  return text && !metadata?.silent ? [{ id, at: created_at, from: role === 'user' ? metadata?.author : metadata?.agentId, role, text }] : []
}
