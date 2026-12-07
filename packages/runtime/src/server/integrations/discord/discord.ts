import * as z from 'zod/mini'
import type { Conversation, Sent } from '@openhut/common/channels/channel.ts'
import { config } from '../../platform/config.ts'
import { db } from '../../platform/db.ts'
import { HttpError, messageOf } from '../../platform/http-error.ts'
import { unseal } from '../../platform/secrets.ts'
import { cardWords, type DiscordCard } from './discord-card.ts'

const Me = z.object({ username: z.string() })
const App = z.object({ flags: z.optional(z.number()), bot_public: z.optional(z.boolean()) })
const Guild = z.object({ id: z.string(), name: z.string() })
const Roles = z.object({ roles: z.array(z.object({ id: z.string(), permissions: z.string() })) })
const MemberRoles = z.object({ roles: z.array(z.string()) })
const Member = z.object({ nick: z.optional(z.nullable(z.string())), user: z.object({ username: z.string(), global_name: z.optional(z.nullable(z.string())) }) })
const Overwrite = z.object({ id: z.string(), type: z.number(), allow: z.string(), deny: z.string() })
const GuildChannel = z.object({ id: z.string(), name: z.string(), type: z.number(), permission_overwrites: z._default(z.array(Overwrite), []) })
const ADMINISTRATOR = 1n << 3n
const VIEW_CHANNEL = 1n << 10n
const TEXT = new Set([0, 5])
const PERMISSIONS = '309304822848'
const MESSAGE_CONTENT = (1 << 18) | (1 << 19)
const MAX_LENGTH = 2000
const MAX_FILES = 10
const SUPPRESS_EMBEDS = 1 << 2
const RETRIES = 3
const MAX_WAIT_MS = 30_000
const Target = z.object({ guild_id: z.optional(z.string()), parent_id: z.optional(z.nullable(z.string())) })
const Created = z.object({ id: z.string() })
const Failure = z.object({ message: z.optional(z.string()), code: z.optional(z.number()), retry_after: z.optional(z.number()) })
const GONE = /code\\*":\s*100(03|08)\b/
const NAME_TAG = /(?<![\w@])@([\p{L}\p{N}_.-]+)/gu
const EVERYONE = new Set(['everyone', 'here'])
const DELETED = 'That channel or thread was deleted in Discord.'
export const DiscordSecrets = z.object({ botToken: z.string() })
export type Upload = { name: string; data: Uint8Array }

export const gone = (err: unknown): boolean => (err instanceof HttpError && err.status === 410) || GONE.test(messageOf(err))

export const discord = {
  async verify({ botToken, channels }: { botToken: string; channels: string[] }): Promise<string> {
    const me = await call({ path: '/users/@me', botToken })
    const user = z.safeParse(Me, me.body)
    if (!me.ok || !user.success) throw new HttpError(400, `Discord didn't accept the bot token (HTTP ${me.status}). Reset it on the Bot page and copy it again.`, { param: 'botToken' })
    const app = z.safeParse(App, (await call({ path: '/applications/@me', botToken })).body)
    if (!app.success || !((app.data.flags ?? 0) & MESSAGE_CONTENT)) throw new HttpError(400, 'Turn on Message Content Intent on the Bot page, then paste the token again.', { param: 'botToken' })
    if (app.data.bot_public) throw new HttpError(400, `Turn Public Bot off on the Bot page, so nobody else can add @${user.data.username} to their server. Then paste the token again.`, { param: 'botToken' })
    await discord.enter({ botToken, ids: channels, bot: `@${user.data.username}` })
    return `@${user.data.username}`
  },

  async name(botToken: string): Promise<string | undefined> {
    const user = z.safeParse(Me, (await call({ path: '/users/@me', botToken })).body)
    return user.success ? `@${user.data.username}` : undefined
  },

  async memberName({ botToken, guildId, userId }: { botToken: string; guildId: string; userId: string }): Promise<string | undefined> {
    const res = await call({ path: `/guilds/${guildId}/members/${userId}`, botToken }).catch(() => undefined)
    const found = res?.ok ? z.safeParse(Member, res.body).data : undefined
    return found && (found.nick || found.user.global_name || found.user.username)
  },

  async roleName({ botToken, guildId, roleId }: { botToken: string; guildId: string; roleId: string }): Promise<string | undefined> {
    const res = await call({ path: `/guilds/${guildId}/roles`, botToken }).catch(() => undefined)
    const roles = res?.ok ? z.safeParse(z.array(z.object({ id: z.string(), name: z.string() })), res.body).data : undefined
    return roles?.find((role) => role.id === roleId)?.name
  },

  async channelName({ botToken, channelId }: { botToken: string; channelId: string }): Promise<string | undefined> {
    const res = await call({ path: `/channels/${channelId}`, botToken }).catch(() => undefined)
    return res?.ok ? z.safeParse(z.object({ name: z.string() }), res.body).data?.name : undefined
  },

  async places({ botToken, ids }: { botToken: string; ids: string[] }): Promise<Record<string, string>> {
    const guilds = new Map<string, Promise<string | undefined>>()
    const guildName = (id: string) => {
      if (!guilds.has(id)) guilds.set(id, call({ path: `/guilds/${id}`, botToken }).then((res) => z.safeParse(Guild, res.body).data?.name, () => undefined))
      return guilds.get(id)
    }
    const named = await Promise.all(ids.map(async (id) => {
      const channel = z.safeParse(z.object({ name: z.string(), guild_id: z.optional(z.string()) }), (await call({ path: `/channels/${id}`, botToken }).catch(() => undefined))?.body).data
      if (!channel) return []
      const guild = channel.guild_id ? await guildName(channel.guild_id) : undefined
      return [[id, guild ? `${guild} › #${channel.name}` : `#${channel.name}`]]
    }))
    return Object.fromEntries(named.flat())
  },

  async enter({ botToken, ids, bot }: { botToken: string; ids: string[]; bot: string }): Promise<void> {
    for (const id of ids) {
      const seen = await call({ path: `/channels/${id}`, botToken })
      if (!seen.ok) throw new HttpError(400, `${bot} can't see channel ${id}. In Discord, open the channel's settings, then Permissions, and add ${bot}. Then try again.`, { param: 'allowed' })
    }
  },

  invite(botToken: string): string {
    return `https://discord.com/oauth2/authorize?${new URLSearchParams({ client_id: discord.appIdOf(botToken), permissions: PERMISSIONS, scope: 'bot' })}`
  },

  appIdOf: (botToken: string): string => Buffer.from(botToken.split('.')[0] ?? '', 'base64').toString('utf8'),

  async conversations({ botToken }: { botToken: string }): Promise<Conversation[]> {
    const guilds = await call({ path: '/users/@me/guilds', botToken })
    const list = z.safeParse(z.array(Guild), guilds.body)
    if (!guilds.ok || !list.success) throw new HttpError(502, `Discord didn't list the bot's servers (HTTP ${guilds.status}). Try again.`)
    const me = z.safeParse(z.object({ id: z.string() }), (await call({ path: '/users/@me', botToken })).body)
    const all = await Promise.all(list.data.map(async (guild) => {
      const [channels, roles, member] = await Promise.all([
        call({ path: `/guilds/${guild.id}/channels`, botToken }).then((res) => z.safeParse(z.array(GuildChannel), res.body)),
        call({ path: `/guilds/${guild.id}`, botToken }).then((res) => z.safeParse(Roles, res.body)),
        call({ path: `/guilds/${guild.id}/members/${me.data?.id ?? ''}`, botToken }).then((res) => z.safeParse(MemberRoles, res.body)),
      ])
      const base = basePermissions({ guildId: guild.id, roles: roles.data?.roles ?? [], mine: member.data?.roles ?? [] })
      return (channels.success ? channels.data : []).filter((each) => TEXT.has(each.type))
        .map((each): Conversation => ({ id: each.id, object: 'conversation', name: each.name, type: isPrivate({ guildId: guild.id, channel: each }) ? 'private' : 'public', shared: false, members: 0, joined: canView({ guildId: guild.id, base, mine: member.data?.roles ?? [], userId: me.data?.id ?? '', channel: each }), group: guild.name }))
    }))
    return all.flat()
  },

  async greet({ botToken, ids, bot }: { botToken: string; ids: string[]; bot: string }): Promise<string[]> {
    const failed: string[] = []
    for (const id of ids) {
      const res = await fetch(`${config.discordApi}/channels/${id}/messages`, { method: 'POST', headers: { authorization: `Bot ${botToken}`, 'content-type': 'application/json' }, body: JSON.stringify({ content: `Hi, I'm ${bot.replace(/^@/, '')}. Mention ${bot} and I'll answer in a thread.` }), signal: AbortSignal.timeout(10_000) }).catch(() => undefined)
      if (!res?.ok) failed.push(id)
    }
    return failed
  },

  async post({ botToken, channelId, threadId, text, card, files = [] }: { botToken: string; channelId: string; threadId?: string; text: string; card?: DiscordCard; files?: Upload[] }): Promise<Sent> {
    const target = threadId ?? channelId
    let found = await call({ path: `/channels/${target}`, botToken })
    if (threadId && z.safeParse(Failure, found.body).data?.code === 10003) {
      await created(write({ path: `/channels/${channelId}/messages/${threadId}/threads`, botToken, body: { name: (text.trim() || card?.embeds[0]?.title || 'Thread').slice(0, 80) } }))
      found = await call({ path: `/channels/${target}`, botToken })
    }
    const info = z.safeParse(Target, found.body).data
    if (z.safeParse(Failure, found.body).data?.code === 10003) throw new HttpError(410, DELETED)
    if (!found.ok || !info) throw new HttpError(400, `The bot can't see that channel (HTTP ${found.status}). In Discord, open the channel's settings, then Permissions, and add the bot.`)
    if (threadId && info.parent_id !== channelId) throw new HttpError(400, 'That thread isn\'t in the channel. Post in the channel instead.')
    const words = card ? cardWords(card) : ''
    const bots = await botsIn({ botToken, guildId: info.guild_id, text: `${text}\n${words}` })
    const sent: string[] = []
    if (text.trim()) {
      const tagged = await tagsIn({ botToken, guildId: info.guild_id, text, bots })
      for (const part of split(tagged.text)) sent.push(await created(write({ path: `/channels/${target}/messages`, botToken, body: { content: part, allowed_mentions: allowedOf(tagged), flags: SUPPRESS_EMBEDS } })))
    }
    for (let at = 0; at < files.length; at += MAX_FILES) sent.push(await created(write({ path: `/channels/${target}/messages`, botToken, body: { allowed_mentions: { parse: [] } }, files: files.slice(at, at + MAX_FILES) })))
    if (card) {
      const pings = await tagsIn({ botToken, guildId: info.guild_id, text: words, bots })
      const content = [...pings.users.map((id) => `<@${id}>`), ...pings.roles.map((id) => `<@&${id}>`)].join(' ')
      sent.push(await created(write({ path: `/channels/${target}/messages`, botToken, body: { content, embeds: card.embeds, components: card.components, allowed_mentions: allowedOf(pings) } })))
    }
    const message = sent[0] ?? ''
    const base = `https://discord.com/channels/${info.guild_id ?? '@me'}`
    return { url: `${base}/${target}/${message}`, messageId: message }
  },
}

export function mention({ text, bots }: { text: string; bots: { name: string; id: string }[] }): { text: string; users: string[] } {
  const users = new Set<string>()
  const tagged = [...bots].sort((a, b) => b.name.length - a.name.length).reduce((out, bot) => out.replace(tagOf(bot.name), () => {
    users.add(bot.id)
    return `<@${bot.id}>`
  }), text)
  return { text: tagged, users: [...users] }
}

const tagOf = (name: string): RegExp => new RegExp(`@${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'gi')

export async function tagsIn({ botToken, guildId, text, bots }: { botToken: string; guildId?: string; text: string; bots: { name: string; id: string }[] }): Promise<{ text: string; users: string[]; roles: string[] }> {
  const tagged = mention({ text, bots })
  const users = new Set([...tagged.users, ...[...text.matchAll(/<@!?(\d+)>/g)].map((match) => match[1] ?? '')])
  const roles = new Set([...text.matchAll(/<@&(\d+)>/g)].map((match) => match[1] ?? ''))
  const nameOf = (raw: string) => raw.replace(/\.+$/, '')
  const names = [...new Set([...tagged.text.matchAll(NAME_TAG)].map((match) => nameOf(match[1] ?? '').toLowerCase()))].filter((name) => name && !EVERYONE.has(name))
  const found = new Map<string, string>()
  if (guildId && names.length) {
    const guildRoles = z.safeParse(z.array(z.object({ id: z.string(), name: z.string() })), (await call({ path: `/guilds/${guildId}/roles`, botToken }).catch(() => undefined))?.body).data ?? []
    for (const name of names) {
      const role = guildRoles.find((each) => each.name.toLowerCase() === name)
      const member = role ? undefined : await memberNamed({ botToken, guildId, name })
      if (role) { roles.add(role.id); found.set(name, `<@&${role.id}>`) }
      if (member) { users.add(member); found.set(name, `<@${member}>`) }
    }
  }
  const out = tagged.text.replace(NAME_TAG, (raw, name: string) => {
    const tag = found.get(nameOf(name).toLowerCase())
    return tag ? raw.replace(`@${nameOf(name)}`, tag) : raw
  })
  return { text: out, users: [...users], roles: [...roles] }
}

const allowedOf = ({ users, roles }: { users: string[]; roles: string[] }) => ({ parse: [], ...users.length && { users }, ...roles.length && { roles } })

async function memberNamed({ botToken, guildId, name }: { botToken: string; guildId: string; name: string }): Promise<string | undefined> {
  const res = await call({ path: `/guilds/${guildId}/members/search?${new URLSearchParams({ query: name, limit: '10' })}`, botToken }).catch(() => undefined)
  const members = res?.ok ? z.safeParse(z.array(z.object({ nick: z.optional(z.nullable(z.string())), user: z.object({ id: z.string(), username: z.string(), global_name: z.optional(z.nullable(z.string())) }) })), res.body).data ?? [] : []
  const exact = members.filter((member) => [member.nick, member.user.global_name, member.user.username].some((each) => each?.toLowerCase() === name))
  return exact.length === 1 ? exact[0]?.user.id : undefined
}

async function botsIn({ botToken, guildId, text }: { botToken: string; guildId?: string; text: string }): Promise<{ name: string; id: string }[]> {
  if (!guildId || !text.includes('@')) return []
  const rows = await db.selectFrom('channel').innerJoin('agent', 'agent.id', 'channel.agent_id').select(['agent.name', 'agent.workspace', 'channel.secrets'])
    .where('channel.kind', '=', 'discord').where('channel.status', '=', 'connected').execute()
  const all = rows.map((row) => ({ name: row.name, workspace: row.workspace, token: DiscordSecrets.parse(JSON.parse(unseal(row.secrets))).botToken }))
  const me = all.find((bot) => bot.token === botToken)
  const named = all.filter((bot) => me && bot.token !== botToken && bot.workspace === me.workspace && tagOf(bot.name).test(text)).map((bot) => ({ name: bot.name, id: discord.appIdOf(bot.token) }))
  const here = await Promise.all(named.map((bot) => call({ path: `/guilds/${guildId}/members/${bot.id}`, botToken }).then((res) => res.ok, () => false)))
  return named.filter((_, index) => here[index])
}

async function call({ path, botToken }: { path: string; botToken: string }): Promise<{ ok: boolean; status: number; body: unknown }> {
  const res = await fetch(`${config.discordApi}${path}`, { headers: { authorization: `Bot ${botToken}` }, signal: AbortSignal.timeout(10_000) })
    .catch((err: unknown) => { throw new HttpError(502, `Discord didn't answer (${messageOf(err).replaceAll(botToken, '…')}). Try again.`) })
  return { ok: res.ok, status: res.status, body: await res.json().catch(() => undefined) }
}

async function write({ path, botToken, body, files = [] }: { path: string; botToken: string; body: Record<string, unknown>; files?: Upload[] }): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${config.discordApi}${path}`, { method: 'POST', headers: { authorization: `Bot ${botToken}`, ...!files.length && { 'content-type': 'application/json' } }, body: files.length ? formOf({ body, files }) : JSON.stringify(body), signal: AbortSignal.timeout(files.length ? 60_000 : 10_000) })
      .catch((err: unknown) => { throw new HttpError(502, `Discord didn't answer (${messageOf(err).replaceAll(botToken, '…')}). Try again.`) })
    if (res.ok) return res.json().catch(() => undefined)
    const failure = z.safeParse(Failure, await res.json().catch(() => undefined)).data
    const wait = (failure?.retry_after ?? Number(res.headers.get('retry-after') ?? 1)) * 1000
    if (res.status === 429 && attempt < RETRIES && wait <= MAX_WAIT_MS) {
      await new Promise((resolve) => setTimeout(resolve, wait))
      continue
    }
    if (res.status === 429) throw new HttpError(429, 'Discord is rate limiting the bot. Try again in a minute.')
    if (failure?.code === 10003 || failure?.code === 10008) throw new HttpError(410, DELETED)
    if (res.status === 401) throw new HttpError(400, 'Discord didn\'t accept the bot token. Reset it on the Bot page and connect Discord again.')
    if (res.status === 403 || res.status === 404) throw new HttpError(400, `The bot can't post there (${failure?.message ?? `HTTP ${res.status}`}). In Discord, open the channel's settings, then Permissions, and let the bot send messages.`)
    throw new HttpError(502, `Discord refused the message (${failure?.message ?? `HTTP ${res.status}`}). Try again.`)
  }
}

function formOf({ body, files }: { body: Record<string, unknown>; files: Upload[] }): FormData {
  const form = new FormData()
  form.append('payload_json', JSON.stringify({ ...body, attachments: files.map((file, id) => ({ id, filename: file.name })) }))
  files.forEach((file, id) => form.append(`files[${id}]`, new Blob([new Uint8Array(file.data)]), file.name))
  return form
}

async function created(answer: Promise<unknown>): Promise<string> {
  const parsed = z.safeParse(Created, await answer)
  if (!parsed.success) throw new HttpError(502, 'Discord took the message but didn\'t say where it went. Check the channel.')
  return parsed.data.id
}

export function split(text: string): string[] {
  const parts: string[] = []
  let rest = text.trim()
  while (rest.length > MAX_LENGTH) {
    const window = rest.slice(0, MAX_LENGTH)
    const at = [window.lastIndexOf('\n'), window.lastIndexOf(' ')].find((index) => index > MAX_LENGTH / 2) ?? MAX_LENGTH
    parts.push(rest.slice(0, at).trimEnd())
    rest = rest.slice(at).trimStart()
  }
  return [...parts, rest]
}

type GuildChannel = z.infer<typeof GuildChannel>

function basePermissions({ guildId, roles, mine }: { guildId: string; roles: { id: string; permissions: string }[]; mine: string[] }): bigint {
  return roles.filter((role) => role.id === guildId || mine.includes(role.id)).reduce((all, role) => all | BigInt(role.permissions), 0n)
}

function isPrivate({ guildId, channel }: { guildId: string; channel: GuildChannel }): boolean {
  const everyone = channel.permission_overwrites.find((each) => each.id === guildId)
  return !!everyone && (BigInt(everyone.deny) & VIEW_CHANNEL) !== 0n
}

function canView({ guildId, base, mine, userId, channel }: { guildId: string; base: bigint; mine: string[]; userId: string; channel: GuildChannel }): boolean {
  if (base & ADMINISTRATOR) return true
  const apply = (now: bigint, overwrites: z.infer<typeof Overwrite>[]) => {
    const deny = overwrites.reduce((all, each) => all | BigInt(each.deny), 0n)
    const allow = overwrites.reduce((all, each) => all | BigInt(each.allow), 0n)
    return (now & ~deny) | allow
  }
  const of = (match: (each: z.infer<typeof Overwrite>) => boolean) => channel.permission_overwrites.filter(match)
  const everyone = apply(base, of((each) => each.id === guildId))
  const roles = apply(everyone, of((each) => each.type === 0 && mine.includes(each.id)))
  return (apply(roles, of((each) => each.type === 1 && each.id === userId)) & VIEW_CHANNEL) !== 0n
}
