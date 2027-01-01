import { markdownToPlainText, parseMarkdown, toPlainText, walkAst } from 'chat'
import type { Kysely } from 'kysely'
import { sql } from 'kysely'
import * as z from 'zod/mini'
import type { PushKind, PushSettings, UpdatePushSettings } from '@openhut/common/team/push.ts'
import { StartedRun } from '@openhut/common/threads/delegation.ts'
import { replyText } from '@openhut/common/threads/reply.ts'
import { durable } from '../../core/durable.ts'
import { botService } from '../bots/bot-service.ts'
import { apns } from '../integrations/apns/apns.ts'
import { publicAddress } from '../platform/address.ts'
import { config } from '../platform/config.ts'
import { db } from '../platform/db.ts'
import type { Database } from '../platform/db-schema.ts'
import { log } from '../platform/events.ts'
import { messageOf } from '../platform/http-error.ts'
import type { Caller } from '../team/identity.ts'
import { roster } from '../team/people.ts'
import { faceService } from '../../plugins/github/faces.ts'
import { mainTurns } from '../threads/main-work.ts'
import { isSavedChat } from '../threads/thread-service.ts'

export const WAIT_MS = 20_000
const LOOK_BACK = 50
const BODY_MAX = 180
const CARDS = ['data-spec', 'data-artifact', 'data-webhook-setup', 'data-checks']
const graphemes = new Intl.Segmenter()

type Meta = Record<string, unknown>
type Said = { role: string; parts: { type: string; text?: string; data?: unknown }[]; metadata?: Meta }
type Stored = Omit<PushSettings, 'object'>

const DEFAULTS: Stored = { on: true, mine: true, routines: true, work: true, agents: {} }

const unseen = durable<{ threadId: string; messageId?: string }>('push-unseen', 'latest', async ({ threadId, messageId }) => {
  await pushService.unseen(threadId, messageId).catch((err: unknown) => log.warn({ event: 'push.failed', thread: threadId, error: messageOf(err) }))
})

export async function createPushTables(database: Kysely<Database>): Promise<void> {
  await sql`create table if not exists push_device (token text primary key, member_id text not null references member(id) on delete cascade,
    session_id text references session(id) on delete cascade, created_at timestamptz not null default now())`.execute(database)
  await sql`create table if not exists push_setting (member_id text primary key references member(id) on delete cascade, value jsonb not null)`.execute(database)
  await sql`create table if not exists push_sent (thread_id text primary key, message_id text not null)`.execute(database)
}

export const pushService = {
  async settings({ actor }: { actor: Caller }): Promise<PushSettings> {
    return { object: 'push_settings', ...await storedOf(actor.id) }
  },

  async update({ actor, patch }: { actor: Caller; patch: UpdatePushSettings }): Promise<PushSettings> {
    const now = await storedOf(actor.id)
    const bots = { ...now.agents }
    for (const [id, mode] of Object.entries(patch.agents ?? {})) {
      if (mode) bots[id] = mode
      else delete bots[id]
    }
    const value: Stored = { on: patch.on ?? now.on, mine: patch.mine ?? now.mine, routines: patch.routines ?? now.routines, work: patch.work ?? now.work, agents: bots }
    await db.insertInto('push_setting').values({ member_id: actor.id, value: JSON.stringify(value) })
      .onConflict((oc) => oc.column('member_id').doUpdateSet({ value: JSON.stringify(value) })).execute()
    return { object: 'push_settings', ...value }
  },

  async register({ actor, token, sessionId }: { actor: Caller; token: string; sessionId?: string }): Promise<void> {
    const row = { token: token.toLowerCase(), member_id: actor.id, session_id: sessionId ?? null }
    await db.insertInto('push_device').values(row).onConflict((oc) => oc.column('token').doUpdateSet({ member_id: row.member_id, session_id: row.session_id })).execute()
  },

  async replied(threadId: string, messageId?: string): Promise<void> {
    if (config.apns) await unseen.send(messageId ?? threadId, { threadId, messageId }, { afterMs: WAIT_MS })
  },

  async unseen(threadId: string, messageId?: string): Promise<void> {
    const rows = await db.selectFrom('message').select(['id', 'body', 'created_at']).where('thread_id', '=', threadId)
      .$if(!!messageId, (query) => query.where('id', '<=', messageId!)).orderBy('id', 'desc').limit(LOOK_BACK).execute()
    const said = rows.filter((row) => messageId || !mainTurns.copiedFrom(row.id)).map((row) => ({ id: row.id, message: JSON.parse(row.body) as Said, at: new Date(row.created_at) }))
    const reply = said[0]
    const meta = reply?.message.metadata ?? {}
    if (!reply || (messageId && reply.id !== messageId) || reply.message.role !== 'assistant' || meta.silent || meta.briefing || meta.privateDraft || meta.notice || meta.stopped) return
    const thread = await db.selectFrom('thread').select(['agent_id', 'channel', 'origin', 'key']).where('id', '=', threadId).executeTakeFirst()
    if (thread?.channel === 'web' && threadId !== thread.agent_id && !isSavedChat(thread)) return
    if (thread && thread.channel !== 'web' && meta.answered) return
    if ((await db.selectFrom('push_sent').select('message_id').where('thread_id', '=', threadId).executeTakeFirst())?.message_id === reply.id) return
    const botId = thread?.agent_id ?? threadId
    if (await backgroundUpdate(botId, threadId, reply.message)) return
    const bot = await db.selectFrom('agent').select(['name', 'owner_id']).where('id', '=', botId).executeTakeFirst()
    if (!bot) return
    const to = recipientOf({ said: said.map((each) => each.message), source: sourceOf(thread?.origin), owner: bot.owner_id })
    const person = await db.selectFrom(roster()).select(['id', 'email', 'role']).where('id', '=', to.personId).where('removed_at', 'is', null).executeTakeFirst()
    if (!person || !(await botService.visibleIds({ actor: person })).has(botId)) return
    if (!wants({ settings: await storedOf(person.id), botId, kind: to.kind })) return
    const member = await db.selectFrom('thread_member').select('seen_at').where('thread_id', '=', threadId).where('email', '=', person.email).executeTakeFirst()
    if (member?.seen_at && new Date(member.seen_at) >= reply.at) return
    await db.insertInto('push_sent').values({ thread_id: threadId, message_id: reply.id })
      .onConflict((oc) => oc.column('thread_id').doUpdateSet({ message_id: reply.id })).execute()
    const devices = await db.selectFrom('push_device').leftJoin('session', 'session.id', 'push_device.session_id')
      .select(['push_device.token', 'push_device.session_id', 'session.expires_at']).where('push_device.member_id', '=', person.id).execute()
    const path = threadId === botId ? `/bots/${botId}` : `/bots/${botId}/threads/${threadId}`
    const alert = { title: bot.name, body: bodyOf(reply.message), group: botId, collapse: threadId, url: `${publicAddress()}${path}`, face: await faceService.publicUrl({ botId }).catch(() => null) }
    for (const device of devices) {
      const signedOut = device.session_id && (!device.expires_at || new Date(device.expires_at) < new Date())
      if (signedOut || await apns.send({ device: device.token, alert }) === 'gone') await db.deleteFrom('push_device').where('token', '=', device.token).execute()
    }
    if (devices.length) log.info({ event: 'push.sent', thread: threadId, kind: to.kind, devices: devices.length })
  },
}

async function backgroundUpdate(botId: string, threadId: string, { metadata, parts }: Said): Promise<boolean> {
  if (metadata?.failed) return false
  const ids = new Set(parts.flatMap(part => part.type === 'data-asks' && Array.isArray(part.data) ? part.data.filter((id): id is string => typeof id === 'string') : []))
  if (ids.size) {
    const quiet = await db.selectFrom('ask').select('id').where('agent_id', '=', botId).where('id', 'in', [...ids])
      .where(eb => eb.or([eb('status', '!=', 'open'), eb('snoozed_until', '>', new Date())])).execute()
    return quiet.length === ids.size
  }
  if (!replyText(parts).trim() && !parts.some(({ type }) => CARDS.includes(type))) return true
  const started = parts.find((part) => part.type === 'data-runs')
  if (!started) return false
  const runs = z.safeParse(z.array(StartedRun), started.data).data
  if (!runs?.length) return false
  // A run that failed to start may never wake the parent, so only quiet active runs.
  const working = await db.selectFrom('delegation').select('thread_id').where('parent_id', '=', typeof metadata?.taskId === 'string' ? metadata.taskId : threadId)
    .where('thread_id', 'in', runs.map((run) => run.id)).where('status', '=', 'working').execute()
  return working.length === runs.length
}

export function recipientOf({ said, source, owner }: { said: Said[]; source?: string; owner: string }): { kind: PushKind; personId: string } {
  const meta = said[0]?.metadata ?? {}
  if (typeof meta.personId === 'string' && !meta.wake) return { kind: 'mine', personId: meta.personId }
  if (source === 'routine' || meta.routine) return { kind: 'routines', personId: owner }
  if (meta.mainWork) return { kind: 'work', personId: owner }
  const asker = said.map((each) => each.metadata?.personId).find((id) => typeof id === 'string')
  return typeof asker === 'string' ? { kind: 'work', personId: asker } : { kind: 'routines', personId: owner }
}

export function wants({ settings, botId, kind }: { settings: Stored; botId: string; kind: PushKind }): boolean {
  const mode = settings.agents[botId]
  if (!settings.on || mode === 'off') return false
  return mode === 'mine' ? kind === 'mine' : settings[kind]
}

export function bodyOf(message: Said): string {
  const reply = replyText(message.parts)
  if (!reply.trim()) return 'Sent you a card'
  const markdown = reply.replace(/^[ \t]*MEDIA:[ \t]*(?:~?\/\S+)[ \t]*$/gm, '')
  const tree = walkAst(parseMarkdown(markdown), (node) => {
    if (node.type === 'html') return null
    if (node.type === 'code' && /^(md|markdown)$/i.test(node.lang ?? '')) return { type: 'text', value: markdownToPlainText(node.value) }
    return node
  })
  const line = toPlainText(tree).trim().split('\n', 1)[0]?.replace(/\s+/g, ' ').trim()
  if (!line) return 'Sent you a message'
  if (line.length <= BODY_MAX) return line
  const end = graphemes.segment(line).containing(BODY_MAX - 1)?.index
  return `${line.slice(0, end).trimEnd()}…`
}

function sourceOf(origin: string | undefined): string | undefined {
  if (!origin) return undefined
  try {
    const platform = (JSON.parse(origin) as { platform?: unknown }).platform
    return typeof platform === 'string' ? platform : undefined
  } catch {
    return undefined
  }
}

async function storedOf(memberId: string): Promise<Stored> {
  const row = await db.selectFrom('push_setting').select('value').where('member_id', '=', memberId).executeTakeFirst()
  const value = typeof row?.value === 'string' ? JSON.parse(row.value) as Partial<Stored> : row?.value as Partial<Stored> | undefined
  return { ...DEFAULTS, ...value, agents: { ...value?.agents } }
}
