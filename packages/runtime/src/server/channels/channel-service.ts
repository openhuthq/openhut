import type { Selectable } from 'kysely'
import type { Deleted } from '@openhut/common/api.ts'
import { ADDRESS, ChannelRecord, ChannelSecrets, type Channel, type ChannelKind, type Conversation, type CreateChannel, type Place, type Sent, type TelegramInvite, type UpdateChannel } from '@openhut/common/channels/channel.ts'
import { db } from '../platform/db.ts'
import type { Database } from '../platform/db-schema.ts'
import { log, emit } from '../platform/events.ts'
import { HttpError, messageOf } from '../platform/http-error.ts'
import { newId, seal, unseal } from '../platform/secrets.ts'
import { deleted } from '../platform/responses.ts'
import { slack } from '../integrations/slack/slack.ts'
import { slackBlocks } from '../integrations/slack/slack-card.ts'
import { telegram, TelegramSecrets } from '../integrations/telegram/telegram.ts'
import { discord } from '../integrations/discord/discord.ts'
import type { FileUpload } from 'chat'
import { fileInHome } from '@openhut/common/threads/thread.ts'
import { agent as autonomous, type ContentRef } from '../../core/agent.ts'
import { discordProfile } from '../integrations/discord/profile.ts'
import { bots, send as discordSend } from '../chat/bots.ts'
import { agentService, mayEdit, type AgentFacts } from '../agents/agent-service.ts'
import { recordsService, type Held } from '../platform/records.ts'
import { HOME } from '../team/home.ts'
import type { Caller } from '../team/identity.ts'
import { audienceOf } from './audience.ts'
import { EXPIRED, telegramCodes, welcome, type Person } from './telegram-codes.ts'
import type { CardSpec } from '@openhut/common/cards/card.ts'
import { cardText } from '../cards/card-service.ts'

const CHANNEL_KINDS = new Set<ChannelKind>(['slack', 'discord'])
const START = /^\/start(?:@\w+)?\s+([\w-]{16,64})$/
const SENDERS: Record<string, (input: { botToken: string; place: Place; text: string; card?: CardSpec; files: FileUpload[] }) => Promise<Sent>> = {
  slack: ({ botToken, place, text, card }) => slack.post({ botToken, channel: place.chat_id, threadTs: place.thread_id, text: card ? [text, cardText(card)].filter(Boolean).join('\n\n') : text, ...card && { blocks: slackBlocks(card) } }),
  telegram: ({ botToken, place, text, card }) => telegram.send({ botToken, chatId: place.chat_id, text: card ? [text, cardText(card)].filter(Boolean).join('\n\n') : text }),
  discord: discordSend,
}
const LABEL = { slack: 'Slack', telegram: 'Telegram', discord: 'Discord' } as const
const MEDIA_LINE = /^[ \t]*MEDIA:[ \t]*(\S+)[ \t]*$/gm
const MAX_UPLOAD = 10 << 20

const CACHE = '/opt/data/cache/'

// A MEDIA: path in the agent's home, or in the cache folder where Hermes saves screenshots.
function mediaRef(path: string): ContentRef | undefined {
  const name = fileInHome(path)
  if (name) return { kind: 'file', name }
  const rest = path.startsWith(CACHE) ? path.slice(CACHE.length) : ''
  const segments = rest.split('/')
  return rest.length < 1024 && segments.length <= 3 && segments.every((each) => each && each !== '.' && each !== '..' && !each.includes('\0')) ? { kind: 'cache', name: rest } : undefined
}

// ponytail: only Discord uploads an agent's MEDIA: files; Slack and Telegram still get the line as text
export async function mediaIn({ agentId, text }: { agentId: string; text: string }): Promise<{ text: string; files: FileUpload[] }> {
  const files: FileUpload[] = []
  let out = text
  for (const [line, path = ''] of text.matchAll(MEDIA_LINE)) {
    const ref = mediaRef(path)
    const data = ref ? await autonomous.content.read(agentId, ref).catch(() => null) : null
    if (!ref || !data || data.length > MAX_UPLOAD) continue
    files.push({ filename: ref.name.slice(ref.name.lastIndexOf('/') + 1), data: Buffer.from(data) })
    out = out.replace(line, '')
  }
  return { text: files.length ? out.replace(/\n{3,}/g, '\n\n').trim() : text, files }
}

export const channelService = {
  async list({ agentId }: { agentId?: string }): Promise<Channel[]> {
    if (agentId) {
      const facts = await agentService.find({ id: agentId })
      return named(await recordsService.list({ collection: 'channel', workspace: facts.workspace, parent: agentId }))
    }
    return named(await recordsService.list({ collection: 'channel', workspace: HOME }))
  },

  async get({ actor, id }: { actor: Caller; id: string }): Promise<Channel> {
    const row = await db.selectFrom('channel').selectAll().where('id', '=', id).executeTakeFirst()
    if (!row) return channelOf({ held: await recordOf(id), qr: null })
    if (row.kind === 'telegram' && row.status === 'linking') return channelOf({ held: await recordOf(id), qr: await owned({ actor, agentId: row.agent_id }).then(() => claimLink(row), () => null) })
    return channelOf({ held: await recordOf(id), qr: null })
  },

  async create({ actor, ...body }: CreateChannel & { actor: Caller }): Promise<Channel> {
    const facts = await owned({ actor, agentId: body.agentId })
    const name = facts.value.name
    const existing = channelsOf(await recordsService.list({ collection: 'channel', workspace: facts.workspace, parent: facts.id }))
    if (existing.some((channel) => channel.kind === body.kind)) throw new HttpError(409, `${name} already has ${LABEL[body.kind]}. Disconnect it first.`)
    const audience = audienceOfBody(body)
    const { status, account, secret } = await setupOf({ body, facts })
    const id = newId('ch')
    const held = await recordsService.put({ collection: 'channel', id, parent: facts.id, workspace: facts.workspace, personal: facts.personal, value: { kind: body.kind, status, account, ...audience, createdAt: new Date().toISOString() } satisfies ChannelRecord, secret })
    emit({ name: 'channel.created', actor, target: { type: 'channel', id, kind: body.kind, agentId: facts.id } })
    const row = await db.selectFrom('channel').selectAll().where('id', '=', id).executeTakeFirst()
    return channelOf({ held: held ?? await recordOf(id), qr: row?.kind === 'telegram' && row.status === 'linking' ? await claimLink(row) : null })
  },

  async telegramInvite({ actor, id }: { actor: Caller; id: string }): Promise<TelegramInvite> {
    const held = await recordOf(id)
    const value = ChannelRecord.parse(held.value)
    await owned({ actor, agentId: held.parent ?? '' })
    if (value.kind !== 'telegram' || value.status !== 'connected' || !value.account) throw new HttpError(409, 'Finish connecting Telegram first, then invite people.')
    return { object: 'telegram_invite', ...await telegramCodes.invite({ channelId: id, agentId: held.parent ?? '', account: value.account }) }
  },

  async telegramStart({ agentId, text, person }: { agentId: string; text: string; person: Person }): Promise<boolean> {
    const code = START.exec(text.trim())?.[1]
    if (!code) return false
    const row = await db.selectFrom('channel').selectAll().where('agent_id', '=', agentId).where('kind', '=', 'telegram').executeTakeFirst()
    if (row?.status === 'linking') {
      const botToken = TelegramSecrets.parse(JSON.parse(unseal(row.secrets))).botToken
      if (await telegramCodes.take({ code, agentId, kind: 'claim' })) await claimed({ row, botToken, person })
      else await telegram.send({ botToken, chatId: person.chatId, text: EXPIRED }).catch(() => undefined)
      return true
    }
    await channelService.telegramJoin({ agentId, code, person }).catch(() => undefined)
    return true
  },

  async telegramJoin({ agentId, code, person }: { agentId: string; code: string; person: Person }): Promise<{ object: 'telegram_join'; joined: boolean }> {
    const invite = await telegramCodes.take({ code, agentId, kind: 'invite' })
    const row = await db.selectFrom('channel').selectAll().where('agent_id', '=', agentId).where('kind', '=', 'telegram').executeTakeFirst()
    const botToken = row && TelegramSecrets.parse(JSON.parse(unseal(row.secrets))).botToken
    if (!invite || !row || !botToken || row.id !== invite.channelId) {
      if (botToken) await telegram.send({ botToken, chatId: person.chatId, text: 'That invite link expired or was already used. Ask for a new one.' }).catch(() => undefined)
      throw new HttpError(404, 'That invite link expired or was already used. Ask for a new one.')
    }
    const held = await recordOf(row.id)
    const current = ChannelRecord.parse(held.value)
    const known = current.ownerAddress === person.userId || current.allowed.includes(person.userId)
    if (!known) {
      const facts = await agentService.find({ id: agentId })
      const add = (value: ChannelRecord): ChannelRecord => ({ ...value, allowed: [...new Set([...value.allowed, person.userId])], names: { ...value.names, [person.userId]: person.name } })
      await recordsService.put({ collection: 'channel', id: row.id, parent: agentId, workspace: facts.workspace, personal: facts.personal, value: add(current), secret: held.secret, reapply: (latest) => ({ value: add(ChannelRecord.parse(latest.value)), secret: latest.secret }) })
      emit({ name: 'channel.updated', target: { type: 'channel', id: row.id, kind: 'telegram', agentId } })
    }
    await telegram.send({ botToken, chatId: person.chatId, text: welcome(person.name) }).catch(() => undefined)
    return { object: 'telegram_join', joined: !known }
  },

  async update({ actor, id, patch }: { actor: Caller; id: string; patch: UpdateChannel }): Promise<Channel> {
    const held = await recordOf(id)
    const current = ChannelRecord.parse(held.value)
    const facts = await owned({ actor, agentId: held.parent ?? '' })
    const wrong = patch.allowed?.find((address) => !ADDRESS[current.kind].pattern.test(address))
    if (wrong) throw new HttpError(400, `${wrong} doesn't look right. ${ADDRESS[current.kind].message}`, { param: 'allowed' })
    if (CHANNEL_KINDS.has(current.kind) && !patch.allowed) throw new HttpError(400, `A ${LABEL[current.kind]} agent answers everyone in the channels you pick. Send allowed with the channel IDs.`, { param: 'allowed' })
    if (current.kind === 'discord' && !patch.allowed?.length) throw new HttpError(400, 'Keep at least one Discord channel. Disconnect Discord to stop it answering.', { param: 'allowed' })
    const botToken = ChannelSecrets.safeParse(held.secret).data?.botToken
    const added = [...new Set(patch.allowed ?? [])].filter((address) => !current.allowed.includes(address))
    const account = current.kind === 'discord' && botToken ? await discord.name(botToken) ?? current.account : current.account
    if (current.kind === 'discord' && botToken && added.length) await discord.enter({ botToken, ids: added, bot: account ?? 'The bot' })
    const live = current.kind === 'discord' && !!patch.allowed?.length ? { status: 'connected' as const } : {}
    const change = (value: ChannelRecord): ChannelRecord => ({ ...value, ...live, account, ...patch.allowed && { allowed: [...new Set(patch.allowed)] }, ...!CHANNEL_KINDS.has(current.kind) && patch.open !== undefined && { open: patch.open } })
    const saved = await recordsService.put({ collection: 'channel', id, parent: facts.id, workspace: facts.workspace, personal: facts.personal, value: change(current), secret: held.secret, reapply: (latest) => ({ value: change(ChannelRecord.parse(latest.value)), secret: latest.secret }) })
    emit({ name: 'channel.updated', actor, target: { type: 'channel', id, kind: current.kind, agentId: facts.id } })
    if (current.kind === 'discord' && botToken && added.length) {
      const failed = await discord.greet({ botToken, ids: added, bot: account ?? 'The bot' })
      if (failed.length) log.warn({ event: 'channel.greet_failed', agent: facts.id, failed })
    }
    return channelOf({ held: saved ?? held, qr: null })
  },

  async postTargets({ agentId }: { agentId: string }): Promise<PostTarget[]> {
    const own = await ownTargets(agentId)
    const taken = new Set(own.map((each) => each.target))
    const rows = await db.selectFrom('agent').select(['id', 'workspace', 'shared']).execute()
    const workspace = rows.find((row) => row.id === agentId)?.workspace ?? HOME
    const borrowed: PostTarget[] = []
    for (const carrier of rows.filter((row) => row.shared && row.id !== agentId && (row.workspace ?? HOME) === workspace).sort((a, b) => a.id.localeCompare(b.id))) {
      for (const each of await ownTargets(carrier.id)) {
        if (!each.target.startsWith('discord:') || taken.has(each.target)) continue
        taken.add(each.target)
        borrowed.push({ ...each, via: carrier.id })
      }
    }
    return [...own, ...borrowed]
  },

  async carrierOf({ agentId, place }: { agentId: string; place: Place }): Promise<string | undefined> {
    const found = (await channelService.postTargets({ agentId })).find((each) => each.target === `${place.platform}:${place.chat_id}`)
    return found && (found.via ?? agentId)
  },

  async places({ agentId }: { agentId: string }): Promise<Place[]> {
    const targets = await channelService.postTargets({ agentId })
    return targets.map((each) => ({ platform: each.target.split(':')[0] ?? '', chat_id: each.chat, chat_name: each.place })).filter((place) => place.platform in SENDERS)
  },

  async send({ agentId, place, text, card, via }: { agentId: string; place: Place; text: string; card?: CardSpec; via?: string }): Promise<Sent> {
    const sender = SENDERS[place.platform]
    if (!sender) throw new HttpError(400, `OpenHut can't post to ${place.platform}. Pick a Slack, Telegram or Discord channel.`)
    const media = place.platform === 'discord' ? await mediaIn({ agentId, text }) : { text, files: [] }
    if (!media.text.trim() && !card && !media.files.length) throw new HttpError(400, 'Send the text to post.')
    const key = `${place.platform}:${place.chat_id}`
    const own = (await ownTargets(agentId)).find((each) => each.target === key)
    const lead = via && via !== agentId ? (await ownTargets(via)).find((each) => each.target === key) : undefined
    const target = own ?? lead ?? (await channelService.postTargets({ agentId })).find((each) => each.target === key)
    if (!target) throw new HttpError(400, `Can't post in ${place.chat_name || 'that channel'}. Connect it to the agent first.`)
    const row = await db.selectFrom('channel').select('secrets').where('id', '=', target.channel).executeTakeFirstOrThrow()
    const botToken = ChannelSecrets.parse(JSON.parse(unseal(row.secrets))).botToken
    if (!botToken) throw new HttpError(409, 'This channel has no bot token. Connect it again on the agent\'s page.')
    return sender({ botToken, place, text: own ? media.text : `${await signature({ agentId, platform: place.platform })} ${media.text}`, card, files: media.files })
  },

  async conversations({ id }: { actor: Caller; id: string }): Promise<Conversation[]> {
    const held = await recordOf(id)
    const kind = ChannelRecord.parse(held.value).kind
    const botToken = ChannelSecrets.safeParse(held.secret).data?.botToken
    if (!botToken || (kind !== 'slack' && kind !== 'discord')) throw new HttpError(404, `Only Slack and Discord have channels to pick. This is ${LABEL[kind]}.`)
    return kind === 'slack' ? slack.conversations({ botToken }) : discord.conversations({ botToken })
  },

  async syncProfile({ actor, id }: { actor: Caller; id: string }): Promise<Channel> {
    const held = await recordOf(id)
    if (ChannelRecord.parse(held.value).kind !== 'discord') throw new HttpError(404, 'Only Discord bots take the agent\'s name and picture.')
    await discordProfile.sync((await owned({ actor, agentId: held.parent ?? '' })).id)
    return channelService.get({ actor, id })
  },

  async delete({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'channel'>> {
    const held = await recordOf(id)
    const facts = await owned({ actor, agentId: held.parent ?? '' })
    await recordsService.remove({ collection: 'channel', workspace: facts.workspace, id })
    emit({ name: 'channel.deleted', actor, target: { type: 'channel', id, kind: ChannelRecord.parse(held.value).kind, agentId: facts.id } })
    return deleted({ id, object: 'channel' })
  },

  async agentOf({ id }: { id: string }): Promise<string | undefined> {
    const row = await db.selectFrom('channel').select('agent_id').where('id', '=', id).executeTakeFirst()
    return row?.agent_id ?? (await recordOf(id).catch(() => null))?.parent
  },

  async applyRecords({ agentId, records }: { agentId: string; records: Held[] }): Promise<() => Promise<void>> {
    const greetings: { botToken: string; ids: string[] }[] = []
    const wanted = new Set<string>()
    for (const held of records) {
      const value = ChannelRecord.safeParse(held.value).data
      if (!value) continue
      wanted.add(held.id)
      const before = await db.selectFrom('channel').selectAll().where('id', '=', held.id).executeTakeFirst()
      const secret = ChannelSecrets.safeParse(held.secret).data
      const fields = { kind: value.kind, status: before?.status === 'connected' ? 'connected' as const : value.status, account: value.account ?? before?.account ?? null, owner_address: value.ownerAddress, open: value.open, allowed: value.allowed.join(','), secrets: secret?.botToken ? seal(JSON.stringify(secret)) : '' }
      await db.insertInto('channel').values({ id: held.id, agent_id: agentId, ...fields, created_at: value.createdAt }).onConflict((oc) => oc.column('id').doUpdateSet(fields)).execute()
      const added = value.allowed.filter((address) => !before || !audienceOf(before).allowed.includes(address))
      if (value.kind === 'slack' && secret?.botToken && before && added.length) greetings.push({ botToken: secret.botToken, ids: added })
    }
    for (const row of await db.selectFrom('channel').selectAll().where('agent_id', '=', agentId).execute()) {
      if (wanted.has(row.id) || await recordsService.held(row.id) === 0) continue
      await disconnect(row)
      await db.deleteFrom('channel').where('id', '=', row.id).execute()
    }
    return async () => {
      const agentName = (await db.selectFrom('agent').select('name').where('id', '=', agentId).executeTakeFirst())?.name ?? 'Your agent'
      for (const { botToken, ids } of greetings) {
        const failed = await slack.enter({ botToken, ids, agentName }).then(() => slack.greet({ botToken, ids, agentName })).catch((err: unknown) => [messageOf(err)])
        if (failed.length) log.warn({ event: 'channel.greet_failed', agent: agentId, failed })
      }
    }
  },
}

async function owned({ actor, agentId }: { actor: Caller; agentId: string }): Promise<AgentFacts> {
  const facts = await agentService.find({ id: agentId })
  if (!mayEdit({ facts, actor })) throw new HttpError(403, `Only ${facts.owner} or an admin can change where ${facts.value.name} talks.`)
  return facts
}

async function recordOf(id: string): Promise<Held> {
  const held = await recordsService.get({ collection: 'channel', workspace: HOME, id })
  if (held && !held.deleted) return held
  throw new HttpError(404, 'That channel doesn\'t exist. It may have been disconnected.')
}

async function setupOf({ body, facts }: { body: CreateChannel; facts: AgentFacts }): Promise<{ status: 'connected' | 'linking'; account: string | null; secret?: ChannelSecrets }> {
  switch (body.kind) {
    case 'slack': {
      const account = await slack.verify({ botToken: body.botToken, configToken: body.configToken, icon: body.icon, agentName: facts.value.name })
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
  const facts = await agentService.find({ id: row.agent_id })
  const held = await recordOf(row.id)
  const own = (value: ChannelRecord): ChannelRecord => ({ ...value, status: 'connected', ownerAddress: person.userId, names: { ...value.names, [person.userId]: person.name } })
  await recordsService.put({ collection: 'channel', id: row.id, parent: row.agent_id, workspace: facts.workspace, personal: facts.personal, value: own(ChannelRecord.parse(held.value)), secret: held.secret, reapply: (latest) => ({ value: own(ChannelRecord.parse(latest.value)), secret: latest.secret }) })
  await db.updateTable('channel').set({ status: 'connected', owner_address: person.userId }).where('id', '=', row.id).execute()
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
  const offline = value.kind === 'discord' ? bots.offline(held.parent ?? '') : undefined
  const outOfSync = value.kind === 'discord' ? discordProfile.problem(held.parent ?? '') : undefined
  return { id: held.id, object: 'channel', agentId: held.parent ?? '', kind: value.kind, status: value.status, account: value.account, ownerAddress: value.ownerAddress, open: value.open, allowed: value.allowed, names: value.names, qr, ...botToken && { link: discord.invite(botToken) }, ...offline && { offline }, ...outOfSync && { outOfSync }, createdAt: value.createdAt }
}

type Row = Selectable<Database['channel']>
export type PostTarget = { channel: string; chat: string; place: string; target: string; via?: string }

async function ownTargets(agentId: string): Promise<PostTarget[]> {
  const rows = await db.selectFrom('channel').selectAll().where('agent_id', '=', agentId).where('status', '=', 'connected').orderBy('created_at').orderBy('id').execute()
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

async function signature({ agentId, platform }: { agentId: string; platform: string }): Promise<string> {
  const name = (await db.selectFrom('agent').select('name').where('id', '=', agentId).executeTakeFirst())?.name ?? 'Another agent'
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
