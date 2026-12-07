import { createHmac } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import * as z from 'zod/mini'
import { runSlackAction } from '../../core/hooks.ts'
import { asks } from '../../core/asks.ts'
import { APP_PLATFORM } from '../../core/plugin.ts'
import { inbox } from '../inbox/inbox.ts'
import { slack, slackSigned, SlackSecrets } from '../integrations/slack/slack.ts'
import { parseUpdate, telegram, TelegramSecrets, type TelegramUpdate } from '../integrations/telegram/telegram.ts'
import { publicAddress } from '../platform/address.ts'
import { config } from '../platform/config.ts'
import { db } from '../platform/db.ts'
import { listen, log } from '../platform/events.ts'
import { HttpError, messageOf } from '../platform/http-error.ts'
import { keyFor, sameSecret, unseal } from '../platform/secrets.ts'
import { recordsService } from '../platform/records.ts'
import type { ThreadPlace } from '../threads/thread-service.ts'
import { audienceOf } from './audience.ts'
import { channelService } from './channel-service.ts'

const SEEN_DAYS = 7
const RELAYED = /^t=(\d+),v1=([a-f0-9]{64})$/
const SLACK_MENTION = /<@([UW][A-Z0-9]+)>/g
const STRANGER = 'This bot only answers people its owner added. Ask them for an invite link.'
const SlackEvent = z.object({
  type: z.string(),
  challenge: z.optional(z.string()),
  event_id: z.optional(z.string()),
  event: z.optional(z.object({
    type: z.string(), subtype: z.optional(z.string()), user: z.optional(z.string()), bot_id: z.optional(z.string()),
    text: z.optional(z.string()), ts: z.string(), thread_ts: z.optional(z.string()), channel: z.string(),
  })),
})
const SlackAction = z.object({
  type: z.literal('block_actions'),
  actions: z.array(z.object({ action_id: z.string(), value: z.optional(z.string()), action_ts: z.optional(z.string()) })),
  user: z.optional(z.object({ id: z.string() })),
})
let listening = new Map<string, string>()

export const inbound = {
  start(): void {
    listen(({ name }) => { if (/^channel\./.test(name)) void inbound.listenTelegram() })
    void inbound.listenTelegram()
    void inbound.dropWhatsapp().catch((err: unknown) => log.warn({ event: 'channel.whatsapp_cleanup_failed', error: messageOf(err) }))
  },

  async slack({ agentId, headers, body }: { agentId: string; headers: IncomingHttpHeaders; body: Buffer }): Promise<unknown> {
    const raw = body.toString('utf8')
    const form = new URLSearchParams(raw).get('payload')
    const parsed = form ? undefined : z.safeParse(SlackEvent, json(raw)).data
    if (parsed?.type === 'url_verification') return { challenge: parsed.challenge }
    const row = await db.selectFrom('channel').select(['secrets', 'allowed']).where('agent_id', '=', agentId).where('kind', '=', 'slack').executeTakeFirst()
    const secrets = row && SlackSecrets.safeParse(JSON.parse(unseal(row.secrets))).data
    if (!row || !secrets) throw new HttpError(404, 'This agent has no Slack app. Connect one on its page first.')
    const signature = header(headers, 'x-slack-signature')
    const receivedAt = relayedAt({ header: header(headers, 'x-openhut-received-at'), signature }) ?? Math.floor(Date.now() / 1000)
    if (!slackSigned({ signingSecret: secrets.signingSecret, timestamp: header(headers, 'x-slack-request-timestamp'), signature, body: raw, receivedAt })) throw new HttpError(401, 'That request isn\'t signed by this agent\'s Slack app.')
    if (form) return clicked({ agentId, botToken: secrets.botToken, payload: json(form) })
    const event = parsed?.event
    if (parsed?.type !== 'event_callback' || !event || !parsed.event_id) return {}
    if (event.type !== 'app_mention' || event.subtype || event.bot_id || !event.user || !row.allowed.split(',').includes(event.channel)) return {}
    const { user, channel, ts } = event
    return once(`slack:${agentId}:${parsed.event_id}`, async () => {
      const text = await named({ text: event.text ?? '', lookUp: (userId) => slack.userName({ botToken: secrets.botToken, userId }) })
      const place: ThreadPlace = { platform: 'slack', chat_id: channel, thread_id: event.thread_ts ?? ts, chat_name: '' }
      const sender = await slack.user({ botToken: secrets.botToken, userId: user })
      const asker = sender?.email && (await db.selectFrom('person').select('id').where('email', '=', sender.email.toLowerCase()).where('removed_at', 'is', null).executeTakeFirst())?.id
      await inbox.receive({ agentId, where: place, title: titleOf(text), said: [{ ref: ts, at: new Date(Number(ts) * 1000), author: sender?.name ?? user, text, ...asker && { meta: { asker } } }] })
    })
  },

  async telegram({ agentId, headers, body }: { agentId: string; headers: IncomingHttpHeaders; body: unknown }): Promise<unknown> {
    const row = await db.selectFrom('channel').selectAll().where('agent_id', '=', agentId).where('kind', '=', 'telegram').executeTakeFirst()
    if (!row) throw new HttpError(404, 'This agent has no Telegram bot. Connect one on its page first.')
    if (!sameSecret({ given: header(headers, 'x-telegram-bot-api-secret-token'), expected: telegramSecret(agentId) })) throw new HttpError(401, 'That request didn\'t come from this agent\'s Telegram bot.')
    const update = parseUpdate(body)
    const message = update?.message
    if (!update || !message?.text || !message.from || message.from.is_bot) return {}
    const { text, from, chat } = message
    const botToken = TelegramSecrets.parse(JSON.parse(unseal(row.secrets))).botToken
    return once(`telegram:${agentId}:${update.update_id}`, async () => {
      const person = { userId: String(from.id), name: [from.first_name, from.last_name].filter(Boolean).join(' ') || 'there', chatId: chat.id }
      if (await channelService.telegramStart({ agentId, text, person })) return
      const audience = audienceOf(row)
      const member = audience.open || audience.ownerAddress === person.userId || audience.allowed.includes(person.userId)
      const direct = chat.type === 'private'
      if (!direct && !addressed({ message, account: row.account ?? '' })) return
      if (!member) {
        if (direct) await telegram.send({ botToken, chatId: chat.id, text: STRANGER }).catch(() => undefined)
        return
      }
      const place: ThreadPlace = { platform: 'telegram', chat_id: String(chat.id), chat_name: direct ? person.name : chat.title ?? '' }
      await inbox.receive({ agentId, where: place, title: titleOf(text), said: [{ ref: String(message.message_id), at: new Date(message.date * 1000), author: person.name, text }] })
    })
  },

  async listenTelegram(): Promise<void> {
    const address = publicAddress()
    const rows = await db.selectFrom('channel').select(['agent_id', 'secrets']).where('kind', '=', 'telegram').execute()
    const next = new Map<string, string>()
    for (const row of rows) {
      const botToken = TelegramSecrets.parse(JSON.parse(unseal(row.secrets))).botToken
      const url = `${address}/inbox/telegram/${row.agent_id}`
      next.set(row.agent_id, `${url} ${botToken}`)
      if (listening.get(row.agent_id) === next.get(row.agent_id) || !address.startsWith('https://')) continue
      await telegram.listen({ botToken, url, secret: telegramSecret(row.agent_id) })
        .catch((err: unknown) => { next.delete(row.agent_id); log.warn({ event: 'telegram.webhook_failed', agent: row.agent_id, error: messageOf(err) }) })
    }
    listening = next
  },

  async dropWhatsapp(): Promise<void> {
    const rows = await db.selectFrom('record').select(['id', 'workspace', 'parent', 'value']).where('collection', '=', 'channel').where('deleted', '=', false).execute()
    const gone = rows.filter((row) => (JSON.parse(row.value) as { kind?: string }).kind === 'whatsapp')
    if (!gone.length) return
    const told = new Set<string>()
    for (const row of gone) {
      await recordsService.remove({ collection: 'channel', workspace: row.workspace, id: row.id })
      const owner = row.parent && (await db.selectFrom('agent').select('owner').where('id', '=', row.parent).executeTakeFirst())?.owner
      if (!row.parent || !owner || told.has(owner)) continue
      told.add(owner)
      await asks.create({ agentId: row.parent, kind: 'send_card', description: 'WhatsApp is no longer part of OpenHut.', origin: { platform: APP_PLATFORM, chat_id: row.parent }, input: {
        icon: 'chat', title: 'WhatsApp was removed',
        text: 'OpenHut no longer connects agents to WhatsApp, so it was disconnected. Slack, Telegram and Discord still work.',
        actions: [{ label: 'Got it', reply: 'Got it.' }],
      } }).catch((err: unknown) => log.warn({ event: 'channel.whatsapp_note_failed', agent: row.parent, error: messageOf(err) }))
    }
    log.info({ event: 'channel.whatsapp_removed', channels: gone.length, owners: told.size })
  },
}

export function relayedAt({ header: value, signature, secret = config.proxySecret }: { header: string; signature: string; secret?: string }): number | undefined {
  const found = RELAYED.exec(value)
  if (!secret || !found) return undefined
  const expected = createHmac('sha256', secret).update(`${found[1]}:${signature}`).digest('hex')
  return sameSecret({ given: found[2], expected }) ? Number(found[1]) : undefined
}

export async function once(key: string, run: () => Promise<void>): Promise<{ duplicate?: true }> {
  await db.deleteFrom('inbound_event').where('at', '<', new Date(Date.now() - SEEN_DAYS * 86_400_000)).execute()
  const fresh = await db.insertInto('inbound_event').values({ key, at: new Date() }).onConflict((conflict) => conflict.column('key').doNothing()).returning('key').executeTakeFirst()
  if (!fresh) return { duplicate: true }
  try {
    await run()
  } catch (err) {
    await db.deleteFrom('inbound_event').where('key', '=', key).execute()
    throw err
  }
  return {}
}

async function clicked({ agentId, botToken, payload }: { agentId: string; botToken: string; payload: unknown }): Promise<unknown> {
  const action = z.safeParse(SlackAction, payload).data
  if (!action) return {}
  const agent = await db.selectFrom('agent').select(['id', 'owner_id', 'net', 'harness']).where('id', '=', agentId).executeTakeFirstOrThrow()
  for (const each of action.actions) {
    const { inject } = await runSlackAction({ agent: { ...agent, harness: agent.harness ?? undefined }, body: { body: payload, action: each } })
    const origin = inject?.origin as { chat_id?: string; thread_id?: string } | undefined
    if (!inject || !origin?.chat_id) continue
    const author = action.user ? await slack.userName({ botToken, userId: action.user.id }) ?? action.user.id : 'Slack'
    const ref = each.action_ts ?? String(Date.now())
    await inbox.receive({ agentId, where: { platform: 'slack', chat_id: origin.chat_id, ...origin.thread_id && { thread_id: origin.thread_id }, chat_name: '' }, said: [{ ref, at: new Date(Number(ref) * 1000 || Date.now()), author, text: inject.text }] })
  }
  return {}
}

export function telegramSecret(agentId: string): string {
  return createHmac('sha256', keyFor('telegram-webhook')).update(agentId).digest('hex')
}

function addressed({ message, account }: { message: NonNullable<TelegramUpdate['message']>; account: string }): boolean {
  const name = account.replace(/^@/, '').toLowerCase()
  return !!name && ((message.text ?? '').toLowerCase().includes(`@${name}`) || message.reply_to_message?.from?.username?.toLowerCase() === name)
}

async function named({ text, lookUp }: { text: string; lookUp: (userId: string) => Promise<string | undefined> }): Promise<string> {
  const ids = [...new Set([...text.matchAll(SLACK_MENTION)].map((match) => match[1]))]
  const found = new Map(await Promise.all(ids.map(async (id) => [id, await lookUp(id)] as const)))
  return text.replace(SLACK_MENTION, (raw, id: string) => {
    const name = found.get(id)
    return name ? `@${name}` : raw
  })
}

function titleOf(text: string): string {
  return text.replace(/@\S+|https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, 100)
}

function header(headers: IncomingHttpHeaders, name: string): string {
  const value = headers[name]
  return Array.isArray(value) ? value[0] ?? '' : value ?? ''
}

function json(raw: string): unknown {
  try { return JSON.parse(raw) } catch { return undefined }
}
