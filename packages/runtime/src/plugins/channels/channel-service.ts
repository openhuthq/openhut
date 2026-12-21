import type { Selectable } from 'kysely'
import type { Deleted } from '@openhut/common/api.ts'
import { ADDRESS, ChannelRecord, ChannelSecrets, type Channel, type ChannelKind, type Conversation, type CreateChannel, type Place, type Sent, type TelegramInvite, type UpdateChannel } from '@openhut/common/channels/channel.ts'
import { db } from '../../server/platform/db.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import { log, emit } from '../../server/platform/events.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { newId, seal, unseal } from '../../server/platform/secrets.ts'
import { deleted } from '../../server/platform/responses.ts'
import { slack } from '../../server/integrations/slack/slack.ts'
import { slackBlocks } from '../../server/integrations/slack/slack-card.ts'
import { telegram, TelegramSecrets } from '../../server/integrations/telegram/telegram.ts'
import { discord } from '../../server/integrations/discord/discord.ts'
import type { FileUpload } from 'chat'
import { fileInHome } from '@openhut/common/threads/thread.ts'
import { type ContentRef } from '../../core/bot.ts'
import { chatFiles } from '../../server/threads/chat-files.ts'
import { discordProfile } from '../../server/integrations/discord/profile.ts'
import { discordBots, send as discordSend, postCard as discordPostCard, editCard as discordEditCard } from '../chat/discord-bots.ts'
import { botService, mayEdit, type BotFacts } from '../../server/bots/bot-service.ts'
import { removal } from '../../server/bots/removal.ts'
import { apply } from '../../server/bots/apply.ts'
import type { Caller } from '../../server/team/identity.ts'
import { audienceOf } from './audience.ts'
import { EXPIRED, telegramCodes, welcome, type Person } from './telegram-codes.ts'
import type { CardSpec } from '@openhut/common/cards/card.ts'
import { cardText } from '../cards/card-service.ts'

const CHANNEL_KINDS = new Set<ChannelKind>(['slack', 'discord'])
const START = /^\/start(?:@\w+)?\s+([\w-]{16,64})$/
const SENDERS: Record<string, (input: { botToken: string; place: Place; text: string; card?: CardSpec; files: FileUpload[] }) => Promise<Sent>> = {
  slack: async ({ botToken, place, text, card, files }) => {
    const sent = text.trim() || card ? await slack.post({ botToken, channel: place.chat_id, threadTs: place.thread_id, text: card ? [text, cardText(card)].filter(Boolean).join('\n\n') : text, ...card && { blocks: slackBlocks(card) } }) : { url: '', messageId: '' }
    if (files.length) await slack.upload({ botToken, channel: place.chat_id, threadTs: place.thread_id, files })
    return sent
  },
  telegram: async ({ botToken, place, text, card, files }) => {
    const sent = text.trim() ? await telegram.send({ botToken, chatId: place.chat_id, text }) : undefined
    if (files.length) await telegram.sendFiles({ botToken, chatId: place.chat_id, files })
    const carded = card ? await telegram.sendCard({ botToken, chatId: place.chat_id, card }) : undefined
    return sent ?? carded ?? { url: '', messageId: '' }
  },
  discord: discordSend,
}
const CARDS: Record<string, { post: (input: { botToken: string; place: Place; card: CardSpec }) => Promise<Sent>; edit: (input: { botToken: string; place: Place; ref: string; card: CardSpec }) => Promise<void> }> = {
  slack: {
    post: ({ botToken, place, card }) => slack.post({ botToken, channel: place.chat_id, threadTs: place.thread_id, text: cardText(card), blocks: slackBlocks(card) }),
    edit: ({ botToken, place, ref, card }) => slack.update({ botToken, channel: place.chat_id, ts: ref, text: cardText(card), blocks: slackBlocks(card) }),
  },
  telegram: {
    post: ({ botToken, place, card }) => telegram.sendCard({ botToken, chatId: place.chat_id, card }),
    edit: ({ botToken, place, ref, card }) => telegram.editCard({ botToken, chatId: place.chat_id, ref, card }),
  },
  discord: { post: discordPostCard, edit: discordEditCard },
}
const LABEL = { slack: 'Slack', telegram: 'Telegram', discord: 'Discord' } as const
const MEDIA_LINE = /^[ \t]*MEDIA:[ \t]*(\S+)[ \t]*$/gm
const MAX_UPLOAD = 10 << 20

const CACHE = '/opt/data/cache/'

// A MEDIA: path in the bot's home or its cache folder.
function mediaRef(path: string): ContentRef | undefined {
  const name = fileInHome(path)
  if (name) return { kind: 'file', name }
  const rest = path.startsWith(CACHE) ? path.slice(CACHE.length) : ''
  const segments = rest.split('/')
  return rest.length < 1024 && segments.length <= 3 && segments.every((each) => each && each !== '.' && each !== '..' && !each.includes('\0')) ? { kind: 'cache', name: rest } : undefined
}

export async function mediaIn({ botId, text }: { botId: string; text: string }): Promise<{ text: string; files: FileUpload[] }> {
  const files: FileUpload[] = []
  let out = text
  for (const [line, path = ''] of text.matchAll(MEDIA_LINE)) {
    const ref = mediaRef(path)
    const data = ref ? await chatFiles.read({ botId, ref }).catch(() => null) : null
    if (!ref || !data || data.length > MAX_UPLOAD) continue
    files.push({ filename: ref.name.slice(ref.name.lastIndexOf('/') + 1), data: Buffer.from(data) })
    out = out.replace(line, '')
  }
  return { text: files.length ? out.replace(/\n{3,}/g, '\n\n').trim() : text, files }
}

async function channelBotFor({ botId, place, via }: { botId: string; place: Place; via?: string }): Promise<{ botToken: string; own: boolean }> {
  const key = `${place.platform}:${place.chat_id}`
  const own = (await ownTargets(botId)).find((each) => each.target === key)
  const lead = via && via !== botId ? (await ownTargets(via)).find((each) => each.target === key) : undefined
  const target = own ?? lead ?? (await channelService.postTargets({ botId })).find((each) => each.target === key)
  if (!target) throw new HttpError(400, `Can't post in ${place.chat_name || 'that channel'}. Connect it to the bot first.`)
  const row = await db.selectFrom('channel').select('secrets').where('id', '=', target.channel).executeTakeFirstOrThrow()
  const botToken = ChannelSecrets.parse(JSON.parse(unseal(row.secrets))).botToken
  if (!botToken) throw new HttpError(409, 'This channel has no bot token. Connect it again on the bot\'s page.')
  return { botToken, own: !!own }
}

export const channelService = {
  async list({ agentId: botId }: { agentId?: string }): Promise<Channel[]> {
    if (botId) {
      await botService.find({ id: botId })
      return named(await heldAll(db.selectFrom('channel').selectAll().where('agent_id', '=', botId)))
    }
    return named(await heldAll(db.selectFrom('channel').selectAll()))
  },

  async get({ actor, id }: { actor: Caller; id: string }): Promise<Channel> {
    const row = await db.selectFrom('channel').selectAll().where('id', '=', id).executeTakeFirst()
    if (!row) return channelOf({ held: await recordOf(id), qr: null })
    await botService.requireVisible({ actor, id: row.agent_id })
    if (row.kind === 'telegram' && row.status === 'linking') return channelOf({ held: await recordOf(id), qr: await owned({ actor, botId: row.agent_id }).then(() => claimLink(row), () => null) })
    return channelOf({ held: await recordOf(id), qr: null })
  },

  async create({ actor, ...body }: CreateChannel & { actor: Caller }): Promise<Channel> {
    const facts = await owned({ actor, botId: body.agentId })
    const name = facts.value.name
    const existing = channelsOf(await heldAll(db.selectFrom('channel').selectAll().where('agent_id', '=', facts.id)))
    if (existing.some((channel) => channel.kind === body.kind)) throw new HttpError(409, `${name} already has ${LABEL[body.kind]}. Disconnect it first.`)
    const audience = audienceOfBody(body)
    const { status, account, secret } = await setupOf({ body, facts })
    const id = newId('ch')
    const held = await save({ id, botId: facts.id, value: { kind: body.kind, status, account, ...audience, createdAt: new Date().toISOString() }, secret })
    emit({ name: 'channel.created', actor, target: { type: 'channel', id, kind: body.kind, agentId: facts.id } })
    const row = await db.selectFrom('channel').selectAll().where('id', '=', id).executeTakeFirst()
    return channelOf({ held, qr: row?.kind === 'telegram' && row.status === 'linking' ? await claimLink(row) : null })
  },

  async telegramInvite({ actor, id }: { actor: Caller; id: string }): Promise<TelegramInvite> {
    const held = await recordOf(id)
    const value = ChannelRecord.parse(held.value)
    await owned({ actor, botId: held.parent ?? '' })
    if (value.kind !== 'telegram' || value.status !== 'connected' || !value.account) throw new HttpError(409, 'Finish connecting Telegram first, then invite people.')
    return { object: 'telegram_invite', ...await telegramCodes.invite({ channelId: id, botId: held.parent ?? '', account: value.account }) }
  },

  async telegramStart({ botId, text, person }: { botId: string; text: string; person: Person }): Promise<boolean> {
    const code = START.exec(text.trim())?.[1]
    if (!code) return false
    const row = await db.selectFrom('channel').selectAll().where('agent_id', '=', botId).where('kind', '=', 'telegram').executeTakeFirst()
    if (row?.status === 'linking') {
      const botToken = TelegramSecrets.parse(JSON.parse(unseal(row.secrets))).botToken
      if (await telegramCodes.take({ code, botId, kind: 'claim' })) await claimed({ row, botToken, person })
      else await telegram.send({ botToken, chatId: person.chatId, text: EXPIRED }).catch(() => undefined)
      return true
    }
    await channelService.telegramJoin({ botId, code, person }).catch(() => undefined)
    return true
  },

  async telegramJoin({ botId, code, person }: { botId: string; code: string; person: Person }): Promise<{ object: 'telegram_join'; joined: boolean }> {
    const invite = await telegramCodes.take({ code, botId, kind: 'invite' })
    const row = await db.selectFrom('channel').selectAll().where('agent_id', '=', botId).where('kind', '=', 'telegram').executeTakeFirst()
    const botToken = row && TelegramSecrets.parse(JSON.parse(unseal(row.secrets))).botToken
    if (!invite || !row || !botToken || row.id !== invite.channelId) {
      if (botToken) await telegram.send({ botToken, chatId: person.chatId, text: 'That invite link expired or was already used. Ask for a new one.' }).catch(() => undefined)
      throw new HttpError(404, 'That invite link expired or was already used. Ask for a new one.')
    }
    const held = await recordOf(row.id)
    const current = ChannelRecord.parse(held.value)
    const known = current.ownerAddress === person.userId || current.allowed.includes(person.userId)
    if (!known) {
      await save({ id: row.id, botId, value: { ...current, allowed: [...new Set([...current.allowed, person.userId])], names: { ...current.names, [person.userId]: person.name } }, secret: held.secret })
      emit({ name: 'channel.updated', target: { type: 'channel', id: row.id, kind: 'telegram', agentId: botId } })
    }
    await telegram.send({ botToken, chatId: person.chatId, text: welcome(person.name) }).catch(() => undefined)
    return { object: 'telegram_join', joined: !known }
  },

  async update({ actor, id, patch }: { actor: Caller; id: string; patch: UpdateChannel }): Promise<Channel> {
    const held = await recordOf(id)
    const current = ChannelRecord.parse(held.value)
    const facts = await owned({ actor, botId: held.parent ?? '' })
    const wrong = patch.allowed?.find((address) => !ADDRESS[current.kind].pattern.test(address))
    if (wrong) throw new HttpError(400, `${wrong} doesn't look right. ${ADDRESS[current.kind].message}`, { param: 'allowed' })
    if (CHANNEL_KINDS.has(current.kind) && !patch.allowed) throw new HttpError(400, `A ${LABEL[current.kind]} bot answers everyone in the channels you pick. Send allowed with the channel IDs.`, { param: 'allowed' })
    if (current.kind === 'discord' && !patch.allowed?.length) throw new HttpError(400, 'Keep at least one Discord channel. Disconnect Discord to stop it answering.', { param: 'allowed' })
    const botToken = ChannelSecrets.safeParse(held.secret).data?.botToken
    const added = [...new Set(patch.allowed ?? [])].filter((address) => !current.allowed.includes(address))
    const account = current.kind === 'discord' && botToken ? await discord.name(botToken) ?? current.account : current.account
    if (current.kind === 'discord' && botToken && added.length) await discord.enter({ botToken, ids: added, discordName: account ?? 'The bot' })
    const live = current.kind === 'discord' && !!patch.allowed?.length ? { status: 'connected' as const } : {}
    const saved = await save({ id, botId: facts.id, value: { ...current, ...live, account, ...patch.allowed && { allowed: [...new Set(patch.allowed)] }, ...!CHANNEL_KINDS.has(current.kind) && patch.open !== undefined && { open: patch.open } }, secret: held.secret })
    emit({ name: 'channel.updated', actor, target: { type: 'channel', id, kind: current.kind, agentId: facts.id } })
    if (current.kind === 'discord' && botToken && added.length) {
      const failed = await discord.greet({ botToken, ids: added, discordName: account ?? 'The bot' })
      if (failed.length) log.warn({ event: 'channel.greet_failed', agent: facts.id, failed })
    }
    return channelOf({ held: saved, qr: null })
  },

  async postTargets({ botId }: { botId: string }): Promise<PostTarget[]> {
    const own = await ownTargets(botId)
    const taken = new Set(own.map((each) => each.target))
    const rows = await db.selectFrom('agent').select(['id', 'shared']).execute()
    const borrowed: PostTarget[] = []
    for (const carrier of rows.filter((row) => row.shared && row.id !== botId).sort((a, b) => a.id.localeCompare(b.id))) {
      for (const each of await ownTargets(carrier.id)) {
        if (!each.target.startsWith('discord:') || taken.has(each.target)) continue
        taken.add(each.target)
        borrowed.push({ ...each, via: carrier.id })
      }
    }
    return [...own, ...borrowed]
  },

  async carrierOf({ botId, place }: { botId: string; place: Place }): Promise<string | undefined> {
    const found = (await channelService.postTargets({ botId })).find((each) => each.target === `${place.platform}:${place.chat_id}`)
    return found && (found.via ?? botId)
  },

  async places({ botId }: { botId: string }): Promise<Place[]> {
    const targets = await channelService.postTargets({ botId })
    return targets.map((each) => ({ platform: each.target.split(':')[0] ?? '', chat_id: each.chat, chat_name: each.place })).filter((place) => place.platform in SENDERS)
  },

  async send({ botId, place, text, card, via }: { botId: string; place: Place; text: string; card?: CardSpec; via?: string }): Promise<Sent> {
    const sender = SENDERS[place.platform]
    if (!sender) throw new HttpError(400, `OpenHut can't post to ${place.platform}. Pick a Slack, Telegram or Discord channel.`)
    const media = await mediaIn({ botId, text })
    if (!media.text.trim() && !card && !media.files.length) throw new HttpError(400, 'Send the text to post.')
    const { botToken, own } = await channelBotFor({ botId, place, via })
    return sender({ botToken, place, text: own || !media.text.trim() ? media.text : `${await signature({ botId, platform: place.platform })} ${media.text}`, card, files: media.files })
  },

  async postCard({ botId, place, card, via }: { botId: string; place: Place; card: CardSpec; via?: string }): Promise<Sent> {
    const cards = CARDS[place.platform]
    if (!cards) throw new HttpError(400, `OpenHut can't post to ${place.platform}.`)
    return cards.post({ botToken: (await channelBotFor({ botId, place, via })).botToken, place, card })
  },

  async editCard({ botId, place, ref, card }: { botId: string; place: Place; ref: string; card: CardSpec }): Promise<void> {
    const cards = CARDS[place.platform]
    if (!cards) return
    await cards.edit({ botToken: (await channelBotFor({ botId, place })).botToken, place, ref, card })
  },

  async botToken({ botId, kind }: { botId: string; kind: string }): Promise<string | undefined> {
    const row = await db.selectFrom('channel').select('secrets').where('agent_id', '=', botId).where('kind', '=', kind as ChannelKind).executeTakeFirst()
    return row ? ChannelSecrets.safeParse(JSON.parse(unseal(row.secrets))).data?.botToken : undefined
  },

  async conversations({ actor, id }: { actor: Caller; id: string }): Promise<Conversation[]> {
    const held = await recordOf(id)
    await owned({ actor, botId: held.parent })
    const kind = ChannelRecord.parse(held.value).kind
    const botToken = ChannelSecrets.safeParse(held.secret).data?.botToken
    if (!botToken || (kind !== 'slack' && kind !== 'discord')) throw new HttpError(404, `Only Slack and Discord have channels to pick. This is ${LABEL[kind]}.`)
    return kind === 'slack' ? slack.conversations({ botToken }) : discord.conversations({ botToken })
  },

  async syncProfile({ actor, id }: { actor: Caller; id: string }): Promise<Channel> {
    const held = await recordOf(id)
    if (ChannelRecord.parse(held.value).kind !== 'discord') throw new HttpError(404, 'Only Discord bots take the bot\'s name and picture.')
    await discordProfile.sync((await owned({ actor, botId: held.parent ?? '' })).id)
    return channelService.get({ actor, id })
  },

  async delete({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'channel'>> {
    const held = await recordOf(id)
    const facts = await owned({ actor, botId: held.parent ?? '' })
    await channelService.drop(id)
    emit({ name: 'channel.deleted', actor, target: { type: 'channel', id, kind: ChannelRecord.parse(held.value).kind, agentId: facts.id } })
    return deleted({ id, object: 'channel' })
  },

  async botOf({ id }: { id: string }): Promise<string | undefined> {
    const row = await db.selectFrom('channel').select('agent_id').where('id', '=', id).executeTakeFirst()
    return row?.agent_id
  },

  async drop(id: string): Promise<void> {
    const row = await db.selectFrom('channel').selectAll().where('id', '=', id).executeTakeFirst()
    if (!row) return
    await disconnect(row)
    await db.deleteFrom('channel').where('id', '=', id).execute()
    await apply.request(row.agent_id).catch((err: unknown) => log.warn({ event: 'agent.reapply_failed', agent: row.agent_id, error: messageOf(err) }))
  }
}

removal.on(async (botId) => {
  for (const row of await db.selectFrom('channel').selectAll().where('agent_id', '=', botId).execute()) await disconnect(row)
})

async function owned({ actor, botId }: { actor: Caller; botId: string }): Promise<BotFacts> {
  const facts = await botService.find({ id: botId })
  if (!mayEdit({ facts, actor })) throw new HttpError(403, `Only ${facts.owner} or an admin can change where ${facts.value.name} talks.`)
  return facts
}

type Held = { id: string; parent: string; value: ChannelRecord; secret?: ChannelSecrets }

const heldOf = (row: Row): Held => ({
  id: row.id, parent: row.agent_id, secret: row.secrets ? ChannelSecrets.parse(JSON.parse(unseal(row.secrets))) : undefined,
  value: { kind: row.kind, status: row.status, account: row.account, ownerAddress: row.owner_address, open: row.open, allowed: row.allowed.split(',').filter(Boolean), names: JSON.parse(row.names) as Record<string, string>, createdAt: new Date(row.created_at).toISOString() },
})

const heldAll = async (query: { execute: () => Promise<Row[]> }): Promise<Held[]> => (await query.execute()).map(heldOf)

async function save({ id, botId, value, secret }: { id: string; botId: string; value: ChannelRecord; secret?: ChannelSecrets }): Promise<Held> {
  const before = await db.selectFrom('channel').selectAll().where('id', '=', id).executeTakeFirst()
  const fields = { kind: value.kind, status: value.status, account: value.account, owner_address: value.ownerAddress, open: value.open, allowed: value.allowed.join(','), names: JSON.stringify(value.names ?? {}), secrets: secret?.botToken ? seal(JSON.stringify(secret)) : '' }
  await db.insertInto('channel').values({ id, agent_id: botId, ...fields }).onConflict((oc) => oc.column('id').doUpdateSet(fields)).execute()
  await apply.request(botId).catch((err: unknown) => log.warn({ event: 'agent.reapply_failed', agent: botId, error: messageOf(err) }))
  const added = value.allowed.filter((address) => before && !audienceOf(before).allowed.includes(address))
  if (value.kind === 'slack' && secret?.botToken && added.length) void greetSlack({ botId, botToken: secret.botToken, ids: added })
  return recordOf(id)
}

async function greetSlack({ botId, botToken, ids }: { botId: string; botToken: string; ids: string[] }): Promise<void> {
  const botName = (await db.selectFrom('agent').select('name').where('id', '=', botId).executeTakeFirst())?.name ?? 'Your bot'
  const failed = await slack.enter({ botToken, ids, botName }).then(() => slack.greet({ botToken, ids, botName })).catch((err: unknown) => [messageOf(err)])
  if (failed.length) log.warn({ event: 'channel.greet_failed', agent: botId, failed })
}

async function recordOf(id: string): Promise<Held> {
  const row = await db.selectFrom('channel').selectAll().where('id', '=', id).executeTakeFirst()
  if (row) return heldOf(row)
  throw new HttpError(404, 'That channel doesn\'t exist. It may have been disconnected.')
}

async function setupOf({ body, facts }: { body: CreateChannel; facts: BotFacts }): Promise<{ status: 'connected' | 'linking'; account: string | null; secret?: ChannelSecrets }> {
  switch (body.kind) {
    case 'slack': {
      const account = await slack.verify({ botToken: body.botToken, configToken: body.configToken, icon: body.icon, botName: facts.value.name })
      return { status: 'connected', account, secret: { botToken: body.botToken, signingSecret: body.signingSecret } }
    }
    case 'telegram': {
      const account = await telegram.verify({ botToken: body.botToken })
      return { status: body.ownerAddress ? 'connected' : 'linking', account, secret: { botToken: body.botToken } }
    }
    case 'discord': {
      const account = await discord.verify({ botToken: body.botToken, channels: body.allowed })
      return { status: body.allowed.length ? 'connected' : 'linking', account, secret: { botToken: body.botToken } }
    }
  }
}

async function disconnect(row: Row): Promise<void> {
  switch (row.kind) {
    case 'slack': return
    case 'telegram':
      await telegramCodes.stop({ channelId: row.id })
      await telegram.stopListening({ botToken: TelegramSecrets.parse(JSON.parse(unseal(row.secrets))).botToken }).catch((err: unknown) => log.warn({ event: 'channel.disconnect_failed', agent: row.agent_id, error: messageOf(err) }))
      return
    case 'discord': return
  }
}

async function claimLink(row: Row): Promise<string | null> {
  if (!row.account) return null
  return telegramCodes.claim({ channelId: row.id, agentId: row.agent_id, account: row.account })
}

async function claimed({ row, botToken, person }: { row: Row; botToken: string; person: Person }): Promise<void> {
  const held = await recordOf(row.id)
  await save({ id: row.id, botId: row.agent_id, value: { ...held.value, status: 'connected', ownerAddress: person.userId, names: { ...held.value.names, [person.userId]: person.name } }, secret: held.secret })
  await telegramCodes.stop({ channelId: row.id, kind: 'claim' })
  await telegram.send({ botToken, chatId: person.chatId, text: welcome(person.name) }).catch(() => undefined)
  emit({ name: 'channel.linked', target: { type: 'channel', id: row.id, kind: 'telegram', agentId: row.agent_id } })
}

function audienceOfBody(body: CreateChannel): Pick<ChannelRecord, 'ownerAddress' | 'open' | 'allowed'> {
  switch (body.kind) {
    case 'slack': return { ownerAddress: '', open: false, allowed: [] }
    case 'discord': return { ownerAddress: '', open: false, allowed: [...new Set(body.allowed)] }
    default: return { ownerAddress: body.ownerAddress ?? '', open: body.open, allowed: body.allowed }
  }
}

function channelsOf(records: Held[]): Channel[] {
  return records.flatMap((held) => ChannelRecord.safeParse(held.value).success ? [channelOf({ held, qr: null })] : []).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

const PLACES_MS = 10 * 60_000
const places = new Map<string, { at: number; names: Promise<Record<string, string>> }>()

function named(records: Held[]): Promise<Channel[]> {
  return Promise.all(channelsOf(records).map(async (channel) => {
    const botToken = channel.kind === 'discord' ? ChannelSecrets.safeParse(records.find((held) => held.id === channel.id)?.secret).data?.botToken : undefined
    if (!botToken || !channel.allowed.length) return channel
    const key = `${channel.id}:${channel.allowed.join(',')}`
    const cached = places.get(key)
    const found = cached && Date.now() - cached.at < PLACES_MS ? cached : { at: Date.now(), names: discord.places({ botToken, ids: channel.allowed }) }
    places.set(key, found)
    return { ...channel, names: { ...channel.names, ...await found.names } }
  }))
}

function channelOf({ held, qr }: { held: Held; qr: string | null }): Channel {
  const value = ChannelRecord.parse(held.value)
  const botToken = value.kind === 'discord' ? ChannelSecrets.safeParse(held.secret).data?.botToken : undefined
  const offline = value.kind === 'discord' ? discordBots.offline(held.parent ?? '') : undefined
  const outOfSync = value.kind === 'discord' ? discordProfile.problem(held.parent ?? '') : undefined
  return { id: held.id, object: 'channel', agentId: held.parent ?? '', kind: value.kind, status: value.status, account: value.account, ownerAddress: value.ownerAddress, open: value.open, allowed: value.allowed, names: value.names, qr, ...botToken && { link: discord.invite(botToken) }, ...offline && { offline }, ...outOfSync && { outOfSync }, createdAt: value.createdAt }
}

type Row = Selectable<Database['channel']>
export type PostTarget = { channel: string; chat: string; place: string; target: string; via?: string }

async function ownTargets(botId: string): Promise<PostTarget[]> {
  const rows = await db.selectFrom('channel').selectAll().where('agent_id', '=', botId).where('status', '=', 'connected').orderBy('created_at').orderBy('id').execute()
  const targets: PostTarget[] = []
  for (const row of rows) {
    if (row.kind === 'slack' || row.kind === 'discord') {
      const names = await namesOf(row)
      for (const chat of row.allowed.split(',').filter(Boolean)) {
        const name = names.get(chat)
        targets.push({ channel: row.id, chat, place: name ? `#${name}` : `${LABEL[row.kind]} channel ${chat}`, target: `${row.kind}:${chat}` })
      }
      continue
    }
    const chats = [...new Set([row.owner_address, ...(row.open ? [] : row.allowed.split(','))].filter(Boolean))]
    for (const chat of chats) {
      targets.push({ channel: row.id, chat, place: chat === row.owner_address ? `your ${LABEL[row.kind]}` : `${LABEL[row.kind]} chat ${chat}`, target: `${row.kind}:${chat}` })
    }
  }
  return targets
}

async function signature({ botId, platform }: { botId: string; platform: string }): Promise<string> {
  const name = (await db.selectFrom('agent').select('name').where('id', '=', botId).executeTakeFirst())?.name ?? 'Another bot'
  return platform === 'discord' ? `**${name}:**` : `*${name}:*`
}

async function namesOf(row: Row): Promise<Map<string, string>> {
  try {
    const botToken = ChannelSecrets.parse(JSON.parse(unseal(row.secrets))).botToken ?? ''
    const found = row.kind === 'slack' ? await slack.conversations({ botToken }) : await discord.conversations({ botToken })
    return new Map(found.map((each) => [each.id, each.name.replace(/^#/, '')]))
  } catch {
    return new Map()
  }
}
