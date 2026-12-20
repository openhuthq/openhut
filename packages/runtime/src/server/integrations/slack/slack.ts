import { createHmac } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import * as z from 'zod/mini'
import type { Conversation, Sent } from '@openhut/common/channels/channel.ts'
import { config } from '../../platform/config.ts'
import { HttpError, messageOf } from '../../platform/http-error.ts'
import { sameSecret } from '../../platform/secrets.ts'

const Failure = z.object({ ok: z.literal(false), error: z.string() })
const Ok = z.object({ ok: z.literal(true) })
const AuthTest = z.object({ ok: z.literal(true), team: z.string(), user: z.string(), bot_id: z.optional(z.string()) })
const SlackBotInfo = z.object({ ok: z.literal(true), bot: z.object({ app_id: z.string() }) })
const RawConversation = z.object({
  id: z.string(), name: z.optional(z.string()), is_private: z.optional(z.boolean()), is_mpim: z.optional(z.boolean()), is_member: z.optional(z.boolean()),
  is_group: z.optional(z.boolean()), is_archived: z.optional(z.boolean()), is_im: z.optional(z.boolean()),
  num_members: z.optional(z.number()), is_ext_shared: z.optional(z.boolean()), is_shared: z.optional(z.boolean()),
})
const ConversationPage = z.object({
  ok: z.literal(true),
  channels: z.array(z.unknown()),
  response_metadata: z.optional(z.object({ next_cursor: z.optional(z.string()) })),
})
export const SlackSecrets = z.object({ botToken: z.string(), signingSecret: z.string() })
const DM_SCOPES = ['im:history']
const TYPES = ['public_channel,private_channel', 'mpim']
const ConversationInfo = z.object({ ok: z.literal(true), channel: RawConversation })
const Posted = z.object({ ok: z.literal(true), ts: z.string() })
const UploadSlot = z.object({ ok: z.literal(true), upload_url: z.string(), file_id: z.string() })
const Permalink = z.object({ ok: z.literal(true), permalink: z.string() })
const UserInfo = z.object({ ok: z.literal(true), user: z.object({ name: z.string(), real_name: z.optional(z.string()), profile: z.optional(z.object({ display_name: z.optional(z.string()), email: z.optional(z.string()) })) }) })
const MAX_AGE_S = 300

export const slack = {
  async verify({ botToken, configToken, icon, botName }: { botToken: string; configToken?: string; icon?: string; botName: string }): Promise<string> {
    const auth = await slackAuth(botToken)
    if (!configToken || !icon) return `${auth.team} · @${auth.user}`
    const info = await call({ method: 'bots.info', token: botToken, params: { bot: auth.bot_id ?? '' }, schema: SlackBotInfo })
    if (!info.ok) throw new HttpError(400, `Slack didn't say which app the bot token belongs to (${info.error}). Copy it again from OAuth & Permissions.`, { param: 'botToken' })
    const form = new FormData()
    form.set('app_id', info.data.bot.app_id)
    form.set('file', new Blob([Buffer.from(icon, 'base64')], { type: 'image/png' }), 'icon.png')
    const set = await call({ method: 'apps.icon.set', token: configToken, form, schema: Ok })
    if (!set.ok) throw new HttpError(400, `Slack didn't give ${botName} its face (${set.error}). Generate a new configuration token and paste it again.`, { param: 'configToken' })
    return `${auth.team} · @${auth.user}`
  },

  async conversations({ botToken }: { botToken: string }): Promise<Conversation[]> {
    const pages = await Promise.all(TYPES.map((types) => listConversations({ botToken, types })))
    const unique = new Map(pages.flat().map((each) => [each.id, each]))
    return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name))
  },

  async enter({ botToken, ids, botName }: { botToken: string; ids: string[]; botName: string }): Promise<void> {
    if (!ids.length) return
    const auth = await slackAuth(botToken)
    for (const id of ids) {
      const info = await call({ method: 'conversations.info', token: botToken, params: { channel: id }, schema: ConversationInfo })
      if (!info.ok && info.error !== 'channel_not_found') throw new HttpError(502, 'Slack couldn’t check the channel. Try again.')
      const conversation = info.ok ? conversationOf(info.data.channel) : undefined
      if (!conversation) throw new HttpError(400, `${botName} can't see that channel in Slack. If it's private, type /invite @${auth.user} in it first.`, { param: 'allowed' })
      if (conversation.joined) continue
      const joined = await call({ method: 'conversations.join', token: botToken, params: { channel: id }, schema: Ok })
      if (!joined.ok) throw new HttpError(400, `${botName} couldn't join #${conversation.name} (${joined.error}). Type /invite @${auth.user} in it instead.`, { param: 'allowed' })
    }
  },

  async greet({ botToken, ids, botName }: { botToken: string; ids: string[]; botName: string }): Promise<string[]> {
    const failed: string[] = []
    for (const id of ids) {
      const sent = await call({ method: 'chat.postMessage', token: botToken, params: { channel: id, text: `Hi, I'm ${botName}. Mention me and I'll answer in a thread.` }, schema: Ok })
      if (!sent.ok) failed.push(`${id}: ${sent.error}`)
    }
    return failed
  },

  async post({ botToken, channel, threadTs, text, blocks }: { botToken: string; channel: string; threadTs?: string; text: string; blocks?: object[] }): Promise<Sent> {
    const body: Record<string, string> = blocks ? { text, blocks: JSON.stringify(blocks) } : { markdown_text: text }
    const sent = await call({ method: 'chat.postMessage', token: botToken, params: { channel, ...body, ...threadTs && { thread_ts: threadTs } }, schema: Posted })
    if (!sent.ok) throw new HttpError(sent.error === 'ratelimited' ? 429 : 400, `Slack refused the message (${sent.error}). ${sent.error === 'not_in_channel' ? 'Add the bot to the channel in Slack.' : 'Try again.'}`)
    const link = await call({ method: 'chat.getPermalink', token: botToken, params: { channel, message_ts: sent.data.ts }, schema: Permalink }).catch(() => undefined)
    return { url: link?.ok ? link.data.permalink : '', messageId: sent.data.ts }
  },

  async update({ botToken, channel, ts, text, blocks }: { botToken: string; channel: string; ts: string; text: string; blocks: object[] }): Promise<void> {
    const done = await call({ method: 'chat.update', token: botToken, params: { channel, ts, text, blocks: JSON.stringify(blocks) }, schema: Ok })
    if (!done.ok) throw new HttpError(400, `Slack didn't update the message (${done.error}).`)
  },

  async ephemeral({ botToken, channel, user, threadTs, text }: { botToken: string; channel: string; user: string; threadTs?: string; text: string }): Promise<void> {
    await call({ method: 'chat.postEphemeral', token: botToken, params: { channel, user, text, ...threadTs && { thread_ts: threadTs } }, schema: Ok })
  },

  async upload({ botToken, channel, threadTs, files }: { botToken: string; channel: string; threadTs?: string; files: { filename: string; data: Buffer | Blob | ArrayBuffer }[] }): Promise<void> {
    const ids: { id: string; title: string }[] = []
    for (const file of files) {
      const blob = new Blob([file.data as ArrayBuffer])
      const slot = await call({ method: 'files.getUploadURLExternal', token: botToken, params: { filename: file.filename, length: String(blob.size) }, schema: UploadSlot })
      if (!slot.ok) throw new HttpError(400, `Slack refused the file ${file.filename} (${slot.error}).`)
      const res = await fetch(slot.data.upload_url, { method: 'POST', body: blob, signal: AbortSignal.timeout(60_000) })
      if (!res.ok) throw new HttpError(502, `Slack didn't take the file ${file.filename} (HTTP ${res.status}).`)
      ids.push({ id: slot.data.file_id, title: file.filename })
    }
    if (!ids.length) return
    const done = await call({ method: 'files.completeUploadExternal', token: botToken, params: { files: JSON.stringify(ids), channel_id: channel, ...threadTs && { thread_ts: threadTs } }, schema: Ok })
    if (!done.ok) throw new HttpError(400, `Slack didn't share the files (${done.error}).`)
  },

  async userName({ botToken, userId }: { botToken: string; userId: string }): Promise<string | undefined> {
    return (await slack.user({ botToken, userId }))?.name
  },

  async user({ botToken, userId }: { botToken: string; userId: string }): Promise<{ name: string; email?: string } | undefined> {
    const found = await call({ method: 'users.info', token: botToken, params: { user: userId }, schema: UserInfo }).catch(() => undefined)
    return found?.ok ? { name: found.data.user.profile?.display_name || found.data.user.real_name || found.data.user.name, email: found.data.user.profile?.email } : undefined
  },
}

export function slackSigned({ signingSecret, timestamp, signature, body, receivedAt }: { signingSecret: string; timestamp: string; signature: string; body: string; receivedAt: number }): boolean {
  const sent = Number(timestamp)
  if (!Number.isInteger(sent) || Math.abs(receivedAt - sent) > MAX_AGE_S) return false
  return sameSecret({ given: signature, expected: `v0=${createHmac('sha256', signingSecret).update(`v0:${timestamp}:${body}`).digest('hex')}` })
}

async function listConversations({ botToken, types }: { botToken: string; types: string }): Promise<Conversation[]> {
  const found: Conversation[] = []
  const seen = new Set<string>()
  let cursor = ''
  do {
    if (seen.has(cursor)) throw new HttpError(502, 'Slack sent the same page of channels twice. Try again.')
    seen.add(cursor)
    const page = () => call({ method: 'conversations.list', token: botToken, params: { types, exclude_archived: 'true', limit: '999', cursor }, schema: ConversationPage })
    let res = await page()
    if (!res.ok && res.retryAfter !== undefined && res.retryAfter >= 0 && res.retryAfter <= 60) {
      await sleep(res.retryAfter * 1000)
      res = await page()
    }
    if (!res.ok) throw new HttpError(502, `Slack didn't list the workspace's channels (${res.error}). Try again.`)
    for (const raw of res.data.channels) {
      const parsed = z.safeParse(RawConversation, raw)
      const conversation = parsed.success && conversationOf(parsed.data)
      if (conversation) found.push(conversation)
    }
    cursor = res.data.response_metadata?.next_cursor ?? ''
  } while (cursor)
  return found
}

function conversationOf(each: z.infer<typeof RawConversation>): Conversation | undefined {
  if (!each.name || each.is_archived || each.is_im) return
  const type = typeOf(each)
  const joined = each.is_member ?? (type !== 'public')
  if (type !== 'public' && !joined) return
  const name = type === 'group' ? groupName(each.name) : each.name
  return { id: each.id, object: 'conversation', name, type, shared: !!(each.is_ext_shared || each.is_shared), members: each.num_members ?? 0, joined }
}

function typeOf(each: z.infer<typeof RawConversation>): Conversation['type'] {
  if (each.is_mpim) return 'group'
  return each.is_private || each.is_group ? 'private' : 'public'
}

function groupName(name: string): string {
  return name.replace(/^mpdm-/, '').replace(/-\d+$/, '').split('--').join(', ')
}

async function slackAuth(botToken: string): Promise<z.infer<typeof AuthTest>> {
  const auth = await call({ method: 'auth.test', token: botToken, schema: AuthTest })
  if (!auth.ok) throw new HttpError(400, `Slack didn't accept the bot token (${auth.error}). Copy it again from OAuth & Permissions.`, { param: 'botToken' })
  if (auth.scopes.some((scope) => DM_SCOPES.includes(scope))) {
    throw new HttpError(400, `This Slack app takes direct messages, so anyone in ${auth.data.team} could talk to the bot. Disconnect Slack and set it up again: the new app answers only in the channels you pick.`, { param: 'botToken' })
  }
  return auth.data
}

async function call<T>({ method, token, params = {}, form, schema }: { method: string; token: string; params?: Record<string, string>; form?: FormData; schema: z.ZodMiniType<T> }): Promise<{ ok: true; data: T; scopes: string[] } | { ok: false; error: string; retryAfter?: number }> {
  const res = await fetch(`${config.slackApi}/${method}`, {
    method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form ?? new URLSearchParams(params), signal: AbortSignal.timeout(10_000),
  }).catch((err: unknown) => { throw new HttpError(502, `Slack didn't answer (${messageOf(err)}). Try again.`) })
  const body: unknown = await res.json().catch(() => undefined)
  if (res.status === 429 && res.headers.has('retry-after')) return { ok: false, error: 'ratelimited', retryAfter: Number(res.headers.get('retry-after')) }
  const ok = z.safeParse(schema, body)
  if (ok.success) return { ok: true, data: ok.data, scopes: (res.headers.get('x-oauth-scopes') ?? '').split(',').map((scope) => scope.trim()) }
  const failure = z.safeParse(Failure, body)
  return { ok: false, error: failure.success ? failure.data.error : `HTTP ${res.status}` }
}
