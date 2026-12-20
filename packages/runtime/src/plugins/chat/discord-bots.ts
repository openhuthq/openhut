import { setTimeout as sleep } from 'node:timers/promises'
import { Chat, ConsoleLogger, type Adapter, type AdapterPostableMessage, type FileUpload, type Logger, type Message } from 'chat'
import { DiscordAdapter } from '@chat-adapter/discord'
import { createPostgresState } from '@chat-adapter/state-pg'
import type pg from 'pg'
import { discordBotsIn, discord, DiscordSecrets, failureOf, gone, split, tagsIn } from '../../server/integrations/discord/discord.ts'
import type { Sent } from '@openhut/common/channels/channel.ts'
import type { CardSpec } from '@openhut/common/cards/card.ts'
import { cardText } from '../cards/card-service.ts'
import { chatCard } from '../cards/chat-card.ts'
import { config } from '../../server/platform/config.ts'
import { db, query, store } from '../../server/platform/db.ts'
import { listen, log } from '../../server/platform/events.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { unseal } from '../../server/platform/secrets.ts'
import { threadService, type ThreadPlace } from '../../server/threads/thread-service.ts'
import { inbox, type Said } from '../inbox/inbox.ts'
import { channelService } from '../channels/channel-service.ts'
import type { MessageMention, Work } from '@openhut/common/threads/thread.ts'
import { durationOf, summaryOf, troubleOf } from '@openhut/common/threads/summary.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { slackTyping } from './slack-app.ts'
import { workFeed } from '../../server/threads/work.ts'
import { ACTION, act } from '../../server/reply/actions.ts'
import { identity } from '../../server/reply/identity.ts'

const SYNC_MS = 10_000
const TYPING_MS = 8_000
const FOREVER_MS = 2 ** 31 - 1
const quiet = new ConsoleLogger('warn')
const CONNECTING = 'Connecting to Discord…'
const SEEN = '👀'
const DONE = '✅'
const FAILED = '⚠️'
const SUPPRESS_EMBEDS = 1 << 2
const EPHEMERAL = 1 << 6
const MAX_FILES = 10
const RETRIES = 3
const MAX_WAIT_MS = 30_000
const HISTORY = 20 // as many earlier messages as a turn is given
const NAME_TOKEN = /<@(?![!&]?\d+>)([^&!>\s][^>\s]*)>/g
const MENTION = /<@!?(\d+)>/g
const ANY_MENTION = /<(@!?|@&|#)(\d+)>/g
const THREAD_EXISTS = /code\\*":\s*160004\b/
const THREAD_TRIES_MS = [0, 1_000, 3_000]
const running = new Map<string, DiscordBot>()
const NAMES_MS = 10 * 60_000
const names = new Map<string, { at: number; name: Promise<string | undefined> }>()
const failed = new Map<string, string>()
let expected = new Set<string>()
let syncing: Promise<void> = Promise.resolve()

class Discord extends DiscordAdapter {
  allowed = new Set<string>()
  created = new Set<string>()
  pings: { users: string[]; roles: string[] } = { users: [], roles: [] }

  protected override buildMessagePayload(message: AdapterPostableMessage, options?: { clearContentForCard?: boolean }): ReturnType<DiscordAdapter['buildMessagePayload']> {
    const built = super.buildMessagePayload(message, options)
    const { users, roles } = this.pings
    Object.assign(built.payload, { allowed_mentions: { parse: [], ...users.length && { users }, ...roles.length && { roles } } })
    if (typeof built.payload.content === 'string') built.payload.content = built.payload.content.replace(NAME_TOKEN, '@$1')
    if (!built.embedCount && !built.componentCount) built.payload.flags = (built.payload.flags ?? 0) | SUPPRESS_EMBEDS
    return built
  }

  async place({ place, name }: { place: ThreadPlace; name: string }): Promise<string | undefined> {
    const read = () => this.discordFetch(`/channels/${place.thread_id ?? place.chat_id}`, 'GET').then((res) => res.json() as Promise<{ guild_id?: string }>)
    return read().catch(async (err: unknown) => {
      if (!place.thread_id || !/\b10003\b/.test(messageOf(err))) throw err
      await this.discordFetch(`/channels/${place.chat_id}/messages/${place.thread_id}/threads`, 'POST', { name: name.slice(0, 80) || 'Thread', auto_archive_duration: 1440 })
      return read()
    }).then((channel) => channel.guild_id)
  }

  protected override async createDiscordThread(channelId: string, messageId: string): ReturnType<DiscordAdapter['createDiscordThread']> {
    if (!this.allowed.has(channelId)) throw new HttpError(403, 'The bot doesn\'t answer in that channel.')
    const thread = await super.createDiscordThread(channelId, messageId)
    if ('owner_id' in thread) this.created.add(thread.id)
    return thread
  }

  async line({ channel, id, text }: { channel: string; id?: string; text: string }): Promise<string> {
    const body = { content: text, flags: SUPPRESS_EMBEDS, allowed_mentions: { parse: [] }, components: [] }
    const res = await this.discordFetch(id ? `/channels/${channel}/messages/${id}` : `/channels/${channel}/messages`, id ? 'PATCH' : 'POST', body)
    return ((await res.json()) as { id: string }).id
  }

  async whisper({ interaction, text }: { interaction: string; text: string }): Promise<void> {
    await this.discordFetch(`/webhooks/${this.applicationId}/${interaction}`, 'POST', { content: text.slice(0, 2000), flags: EPHEMERAL })
  }

  async threadOn({ channelId, messageId }: { channelId: string; messageId: string }): Promise<string | undefined> {
    for (const wait of THREAD_TRIES_MS) {
      await sleep(wait)
      const thread = await this.createDiscordThread(channelId, messageId).catch(() => this.discordFetch(`/channels/${messageId}`, 'GET').then((res) => res.json() as Promise<{ id: string; parent_id?: string }>).catch(() => undefined))
      if (thread && (!('parent_id' in thread) || thread.parent_id === channelId)) return thread.id
    }
    return undefined
  }
}

export const discordBots = {
  start(): void {
    listen(({ name }) => { if (/^(agent|channel)\./.test(name)) void discordBots.sync() })
    setInterval(() => void discordBots.sync(), SYNC_MS).unref()
    void discordBots.sync()
  },

  sync(): Promise<void> {
    syncing = syncing.then(sync).catch((err: unknown) => log.warn({ event: 'chat.bots_sync_failed', error: messageOf(err) }))
    return syncing
  },

  offline(botId: string): string | undefined {
    if (!expected.has(botId) || running.get(botId)?.connected) return undefined
    return failed.get(botId) ?? CONNECTING
  },

  async typing({ threadId, botId }: { threadId: string; botId?: string }): Promise<() => Promise<void>> {
    const where = await threadService.whereOf(threadId)
    const place = where.place
    if (place?.platform === 'slack') return slackTyping({ threadId, botId: botId ?? where.agentId, place })
    const discordBot = place?.platform === 'discord' ? running.get(botId ?? where.agentId) : undefined
    if (!discordBot || !place) return async () => undefined
    const target = sdkId(place)
    const channel = place.thread_id ?? place.chat_id
    const started = Date.now()
    let work: Work | undefined
    let shown = ''
    let line: Promise<string | undefined> | undefined
    const show = (done: boolean) => {
      const text = work ? progressLine({ work: done ? work : { ...work, ms: Date.now() - started }, done }) : ''
      if (!text || text === shown) return line
      shown = text
      line = (line ?? Promise.resolve(undefined)).then(async (id) => {
        if (!id) return discordBot.adapter.line({ channel, text })
        await discordBot.adapter.line({ channel, id, text }).catch(() => undefined)
        return id
      }).catch(() => undefined)
      return line
    }
    const unwatch = workFeed.watch({ threadId, botId: botId ?? where.agentId, on: (next) => {
      work = next
      if (!line) void show(false)
    } })
    const tick = () => {
      void discordBot.adapter.startTyping(target).catch(() => undefined)
      void show(false)
    }
    tick()
    const timer = setInterval(tick, TYPING_MS)
    return async () => {
      clearInterval(timer)
      unwatch()
      await show(true)
      const seen = discordBot.seen.get(place.thread_id ?? '') ?? []
      discordBot.seen.delete(place.thread_id ?? '')
      await Promise.all(seen.map(async ({ at, message }) => {
        await discordBot.adapter.removeReaction(at, message, SEEN).catch(() => undefined)
        await discordBot.adapter.addReaction(at, message, work?.error === undefined ? DONE : FAILED).catch(() => undefined)
      }))
    }
  },
}

export async function send({ botToken, place, text, card, files }: { botToken: string; place: ThreadPlace; text: string; card?: CardSpec; files: FileUpload[] }): Promise<Sent> {
  const adapter = new Discord({ botToken, applicationId: discord.appIdOf(botToken), webhookVerifier: () => false, apiUrl: config.discordApi, logger: quiet, userName: 'openhut' })
  const target = sdkId(place)
  const posted: string[] = []
  const post = async (message: AdapterPostableMessage) => {
    for (let tries = 0; ; tries++) {
      const done = await adapter.postMessage(target, message).then((sent) => posted.push(sent.id), (err: unknown) => err)
      const wait = done instanceof Error && / 429 /.test(done.message) ? Number(/"retry_after":\s*([\d.]+)/.exec(done.message)?.[1] ?? 1) * 1000 : undefined
      if (!(done instanceof Error)) return
      if (wait === undefined || tries >= RETRIES || wait > MAX_WAIT_MS) throw done
      await sleep(wait)
    }
  }
  try {
    const guildId = await adapter.place({ place, name: text.trim() || card?.elements[card.root]?.props.title?.toString() || '' })
    if (text.trim()) {
      const tagged = await tagsIn({ botToken, guildId, text, targets: await discordBotsIn({ botToken, guildId, text }) })
      adapter.pings = tagged
      for (const part of split(tagged.text)) await post({ raw: part })
      adapter.pings = { users: [], roles: [] }
    }
    for (let at = 0; at < files.length; at += MAX_FILES) await post({ raw: '', files: files.slice(at, at + MAX_FILES) })
    const element = card && chatCard(card)
    if (element) await post({ card: element, fallbackText: cardText(card) })
    else if (card) for (const part of split(cardText(card))) await post({ raw: part })
    const base = `https://discord.com/channels/${guildId ?? '@me'}`
    return { url: `${base}/${place.thread_id ?? place.chat_id}/${posted[0] ?? ''}`, messageId: posted[0] ?? '' }
  } catch (err) {
    throw failureOf(err)
  }
}

export async function postCard({ botToken, place, card }: { botToken: string; place: ThreadPlace; card: CardSpec }): Promise<Sent> {
  return send({ botToken, place, text: '', card, files: [] })
}

export async function editCard({ botToken, place, ref, card }: { botToken: string; place: ThreadPlace; ref: string; card: CardSpec }): Promise<void> {
  const adapter = new Discord({ botToken, applicationId: discord.appIdOf(botToken), webhookVerifier: () => false, apiUrl: config.discordApi, logger: quiet, userName: 'openhut' })
  const element = chatCard(card)
  await adapter.editMessage(sdkId(place), ref, element ? { card: element, fallbackText: cardText(card) } : { raw: cardText(card) }).catch((err: unknown) => { throw failureOf(err) })
}

export function progressLine({ work, done }: { work: Work; done: boolean }): string {
  const summary = summaryOf(work)
  if (!summary) return ''
  const { failed } = troubleOf(work)
  const mark = !done ? '⏳' : work.error === undefined ? '✓' : '✕'
  return `-# ${mark} ${summary} · ${durationOf(work.ms)}${failed ? ` · ${failed} failed` : ''}`
}

export const chatState = (botId: string) => createPostgresState({ client: store.kind === 'postgres' ? store.pool : { query, end: async () => undefined } as unknown as pg.Pool, keyPrefix: botId, logger: quiet })

// What people said in a chat app's thread before this mention. Once the thread is saved, bots' own posts are in it already.
export async function earlierIn({ adapter, id, before, place }: { adapter: Adapter; id: string; before: string; place: ThreadPlace }): Promise<Said[]> {
  const known = await threadService.placed(place)
  const { messages } = await adapter.fetchMessages(id, { limit: HISTORY, cursor: before }).catch((err: unknown) => {
    log.warn({ event: 'chat.history_failed', platform: place.platform, error: messageOf(err) })
    return { messages: [] }
  })
  return messages.filter((each) => !(known && each.author.isBot)).map(({ id: ref, author, text, raw, metadata }) => ({
    ref, at: metadata.dateSent, author: (place.platform === 'slack' ? author.userName : author.fullName) || author.userName, meta: { overheard: true },
    text: (raw as { content?: string }).content || text, // Discord's text loses the <@id> tags `named` needs
  }))
}

async function sync(): Promise<void> {
  const rows = await orgScope.everywhere(() => db.selectFrom('channel').innerJoin('agent', (join) => join.onRef('agent.id', '=', 'channel.agent_id').onRef('agent.org_id', '=', 'channel.org_id')).select(['channel.org_id', 'channel.agent_id', 'channel.secrets', 'channel.allowed'])
    .where('channel.kind', '=', 'discord').where('channel.status', '=', 'connected').execute())
  const wanted = new Map(rows.map((row) => [row.agent_id, { org: row.org_id, token: DiscordSecrets.parse(JSON.parse(unseal(row.secrets))).botToken, allowed: row.allowed.split(',').filter(Boolean) }]))
  expected = new Set(wanted.keys())
  for (const [botId, discordBot] of running) if (wanted.get(botId)?.token !== discordBot.token) stop(botId)
  for (const [botId, { org, token, allowed }] of wanted) {
    const discordBot = running.get(botId) ?? await orgScope.run(org, () => start({ botId, token }))
    discordBot.adapter.allowed = new Set(allowed)
  }
}

async function start({ botId, token }: { botId: string; token: string }): Promise<DiscordBot> {
  const halt = new AbortController()
  const discordBot = { token, halt, connected: false, seen: new Map() } as DiscordBot
  const adapter = new Discord({ botToken: token, applicationId: discord.appIdOf(token), webhookVerifier: () => false, apiUrl: config.discordApi, logger: watch({ botId, bot: discordBot }), userName: botId })
  discordBot.adapter = adapter
  const sdk = new Chat({ userName: botId, adapters: { discord: adapter }, state: chatState(botId), concurrency: 'concurrent', logger: quiet })
  const hear = async ({ id }: { id: string }, message: Message, overheard = false) => {
    const { guildId, channelId, threadId: inThread } = adapter.decodeThreadId(id)
    if (adapter.isDM(id) || !adapter.allowed.has(channelId) || message.author.isBot === true) return
    if (overheard && !(inThread && await threadService.placed({ platform: 'discord', chat_id: channelId, thread_id: inThread, chat_name: '' }))) return
    if (!overheard) void adapter.addReaction(id, message.id, SEEN).catch(() => undefined)
    const discordBots = await discordBotNames()
    const readable = (text: string) => named({ text, lookUp: async (userId) => discordBots.get(userId) ?? nameOf({ botToken: token, guildId, userId }) })
    const text = await readable(message.text)
    const threadId = inThread ?? await adapter.threadOn({ channelId, messageId: message.id })
    if (!threadId) log.warn({ event: 'chat.discord_no_thread', agent: botId, channel: channelId })
    if (!overheard && threadId) discordBot.seen.set(threadId, [...discordBot.seen.get(threadId) ?? [], { at: id, message: message.id }])
    const place: ThreadPlace = { platform: 'discord', chat_id: channelId, ...threadId && { thread_id: threadId }, chat_name: '', url: `https://discord.com/channels/${guildId}/${threadId ?? channelId}` }
    const title = message.text.replace(/<@[!&]?\d+>|https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Discord'
    if (threadId && adapter.created.delete(threadId)) void adapter.setThreadTitle(adapter.encodeThreadId({ guildId, channelId, threadId }), title).catch(() => undefined)
    const mentions = await mentionsOf({ text: message.text, bots: discordBots, lookUp: {
      person: (userId) => nameOf({ botToken: token, guildId, userId }),
      role: (roleId) => discord.roleName({ botToken: token, guildId, roleId }),
      channel: (id) => discord.channelName({ botToken: token, channelId: id }),
    } })
    const carried = await carriedFor({ place, botId })
    const to = taggedDiscordBots(message.text).map((id) => id === botId && carried ? carried : id)
    const asker = (await identity.memberOf({ platform: 'discord', id: message.author.userId }))?.id
    const earlier = overheard || !inThread ? [] : await earlierIn({ adapter, id, before: message.id, place })
    const before = await Promise.all(earlier.map(async (each) => ({ ...each, text: await readable(each.text) })))
    await inbox.receive({ botId: carried ?? botId, where: place, title, said: [...before, { ref: message.id, at: message.metadata.dateSent, author: message.author.fullName || message.author.userName, text, meta: { to, ...asker && { asker }, ...mentions.length && { mentions }, ...overheard && { overheard } } }] })
  }
  sdk.onNewMention((thread, message) => hear(thread, message))
  sdk.onNewMessage((thread, message) => hear(thread, message, true))
  sdk.onAction(async (event) => {
    const { guildId, channelId, threadId } = adapter.decodeThreadId(event.threadId)
    if (!adapter.allowed.has(channelId) || event.user.isBot === true) return
    if (ACTION.test(event.actionId)) {
      const said = await act({ user: { platform: 'discord', id: event.user.userId }, botId, actionId: event.actionId })
      const interaction = (event.raw as { token?: string } | undefined)?.token
      if (said && interaction) await adapter.whisper({ interaction, text: said })
        .catch((err: unknown) => log.warn({ event: 'chat.ephemeral_failed', agent: botId, error: messageOf(err) }))
      return
    }
    const place: ThreadPlace = { platform: 'discord', chat_id: channelId, ...threadId && { thread_id: threadId }, chat_name: '', url: `https://discord.com/channels/${guildId}/${threadId ?? channelId}` }
    await inbox.receive({ botId, where: place, title: 'Discord', said: [{ ref: `${event.messageId}:${event.actionId}:${event.user.userId}:${Date.now()}`, at: new Date(), author: event.user.fullName || event.user.userName, text: event.value ?? event.actionId, meta: { to: [botId] } }] })
  })
  await sdk.initialize()
  running.set(botId, discordBot)
  // ponytail: one Discord gateway per bot in the API process, no sharding; move to a worker if a bot outgrows one shard
  await adapter.startGatewayListener({ waitUntil: (task) => void task.finally(() => { if (running.get(botId) === discordBot) running.delete(botId) }) }, FOREVER_MS, halt.signal)
  return discordBot
}

async function discordBotNames(): Promise<Map<string, string>> {
  const ids = [...running.keys()]
  const rows = ids.length ? await db.selectFrom('agent').select(['id', 'name']).where('id', 'in', ids).execute() : []
  const names = new Map(rows.map((row) => [row.id, row.name]))
  return new Map([...running].flatMap(([botId, discordBot]) => names.has(botId) ? [[discord.appIdOf(discordBot.token), names.get(botId) ?? '']] : []))
}

type Lookup = (id: string) => Promise<string | undefined>

export async function mentionsOf({ text, bots, lookUp }: { text: string; bots: Map<string, string>; lookUp: { person: Lookup; role: Lookup; channel: Lookup } }): Promise<MessageMention[]> {
  const found = new Map<string, { id: string; kind: MessageMention['kind'] }>()
  for (const [, sigil, id] of text.matchAll(ANY_MENTION)) {
    const kind = ({ '#': 'channel', '@&': 'role' } as const)[sigil as '#' | '@&'] ?? (bots.has(id) ? 'agent' : 'person')
    found.set(`${kind}:${id}`, { id, kind })
  }
  const named = await Promise.all([...found.values()].map(async ({ id, kind }) => {
    const name = kind === 'agent' ? bots.get(id) : await lookUp[kind](id).catch(() => undefined)
    return name ? [{ id, kind, name }] : []
  }))
  return named.flat()
}

async function carriedFor({ place, botId }: { place: ThreadPlace; botId: string }): Promise<string | undefined> {
  const thread = await threadService.placed(place)
  const lead = thread && (await threadService.whereOf(thread)).agentId
  return lead && lead !== botId && await channelService.carrierOf({ botId: lead, place }) === botId ? lead : undefined
}

function taggedDiscordBots(text: string): string[] {
  const ids = new Set([...text.matchAll(MENTION)].map((match) => match[1]))
  return [...running].filter(([, discordBot]) => ids.has(discord.appIdOf(discordBot.token))).map(([botId]) => botId)
}

export async function named({ text, lookUp }: { text: string; lookUp: (userId: string) => Promise<string | undefined> }): Promise<string> {
  const ids = [...new Set([...text.matchAll(MENTION)].map((match) => match[1]))]
  const found = new Map(await Promise.all(ids.map(async (id) => [id, await lookUp(id)] as const)))
  return text.replace(MENTION, (raw, id: string) => {
    const name = found.get(id)
    return name ? `@${name}` : raw
  })
}

function nameOf({ botToken, guildId, userId }: { botToken: string; guildId: string; userId: string }): Promise<string | undefined> {
  const key = `${guildId}:${userId}`
  const cached = names.get(key)
  if (cached && Date.now() - cached.at < NAMES_MS) return cached.name
  const name = discord.memberName({ botToken, guildId, userId })
  names.set(key, { at: Date.now(), name })
  void name.then((found) => { if (!found) names.delete(key) })
  return name
}

function stop(botId: string): void {
  running.get(botId)?.halt.abort()
  running.delete(botId)
}

function watch({ botId, bot: discordBot }: { botId: string; bot: DiscordBot }): Logger {
  const logger: Logger = {
    child: () => logger,
    debug: () => undefined,
    info: (message) => {
      if (message !== 'Discord Gateway connected') return
      discordBot.connected = true
      failed.delete(botId)
      log.info({ event: 'chat.bot_connected', agent: botId })
    },
    warn: (message, ...args) => quiet.warn(message, ...args),
    error: (message, ...args) => {
      const error = JSON.stringify(args)
      if (THREAD_EXISTS.test(error) || gone(error)) return
      if (message === 'Discord Gateway listener error') failed.set(botId, reasonOf(error))
      log.warn({ event: 'chat.bot_error', agent: botId, message, error: error.slice(0, 500) })
    },
  }
  return logger
}

function reasonOf(error: string): string {
  if (/disallowed intents/i.test(error)) return 'Turn on Message Content Intent on the Bot page in Discord.'
  if (/token/i.test(error)) return 'Discord didn\'t accept the bot token. Connect Discord again with a new token.'
  return 'Can\'t reach Discord. OpenHut keeps trying.'
}

const sdkId = (place: ThreadPlace): string => `discord:_:${place.chat_id}${place.thread_id ? `:${place.thread_id}` : ''}`

type DiscordBot = { token: string; adapter: Discord; halt: AbortController; connected: boolean; seen: Map<string, { at: string; message: string }[]> }
