import * as z from 'zod/mini'
import { config } from '../../platform/config.ts'
import { db } from '../../platform/db.ts'
import { listen, log } from '../../platform/events.ts'
import { messageOf } from '../../platform/http-error.ts'
import { recordsService } from '../../platform/records.ts'
import { unseal } from '../../platform/secrets.ts'
import { HOME } from '../../team/home.ts'
import { DiscordSecrets } from './discord.ts'

const NAME_LIMIT_MS = 30 * 60_000
const MAX_WAIT_MS = 2 ** 31 - 1
const NICK_MAX = 32
const Me = z.object({ username: z.string() })
const App = z.object({ description: z._default(z.string(), '') })
const AgentBio = z.object({ bio: z._default(z.string(), '') })
const Guilds = z.array(z.object({ id: z.string(), name: z.string() }))
const FieldErrors = z.optional(z.object({ _errors: z.optional(z.array(z.object({ code: z.optional(z.string()), message: z.optional(z.string()) }))) }))
const Failure = z.object({ message: z.optional(z.string()), retry_after: z.optional(z.number()), errors: z.optional(z.object({ username: FieldErrors, avatar: FieldErrors, description: FieldErrors })) })
const problems = new Map<string, string>()
const queues = new Map<string, Promise<void>>()
const retries = new Map<string, NodeJS.Timeout>()

export const discordProfile = {
  start(): void {
    listen(({ name, target }) => {
      const agentId = target?.type === 'agent' ? target.id : target?.agentId
      if (typeof agentId !== 'string') return
      const renamed = name === 'agent.updated' && Array.isArray(target?.fields) && (target.fields.includes('name') || target.fields.includes('bio'))
      const connected = /^channel\.(created|updated|linked)$/.test(name) && target?.kind === 'discord'
      if (renamed || connected || name === 'agent.face_saved') void discordProfile.sync(agentId)
      if (name === 'channel.deleted' || name === 'agent.deleted') problems.delete(agentId)
    })
    void db.selectFrom('channel').select('agent_id').where('kind', '=', 'discord').where('status', '=', 'connected').execute()
      .then((rows) => Promise.all(rows.map((row) => discordProfile.sync(row.agent_id))))
      .catch((err: unknown) => log.warn({ event: 'discord.profile_boot_failed', error: messageOf(err) }))
  },

  sync(agentId: string): Promise<void> {
    const next = (queues.get(agentId) ?? Promise.resolve()).then(() => syncNow(agentId)).catch((err: unknown) => {
      problems.set(agentId, `Can't reach Discord (${messageOf(err)}). Try again.`)
      log.warn({ event: 'discord.profile_failed', agent: agentId, error: messageOf(err) })
    })
    queues.set(agentId, next)
    return next
  },

  problem: (agentId: string): string | undefined => problems.get(agentId),
}

async function syncNow(agentId: string): Promise<void> {
  clearTimeout(retries.get(agentId))
  retries.delete(agentId)
  const row = await db.selectFrom('channel').innerJoin('agent', 'agent.id', 'channel.agent_id')
    .leftJoin('github_face', 'github_face.agent_id', 'channel.agent_id').leftJoin('discord_profile', 'discord_profile.agent_id', 'channel.agent_id')
    .select(['agent.name', 'channel.secrets', 'github_face.sha256', 'github_face.png', 'discord_profile.face', 'discord_profile.nick'])
    .where('channel.agent_id', '=', agentId).where('channel.kind', '=', 'discord').where('channel.status', '=', 'connected').executeTakeFirst()
  problems.delete(agentId)
  if (!row) return
  const botToken = DiscordSecrets.parse(JSON.parse(unseal(row.secrets))).botToken
  const save = (values: { face?: string; nick?: boolean }) => db.insertInto('discord_profile').values({ agent_id: agentId, face: null, nick: false, ...values })
    .onConflict((conflict) => conflict.column('agent_id').doUpdateSet(values)).execute()
  const found: string[] = []
  if (row.sha256 && row.png && row.sha256 !== row.face) {
    const res = await request({ method: 'PATCH', path: '/users/@me', botToken, body: { avatar: `data:image/png;base64,${row.png}` } })
    if (res.ok) await save({ face: row.sha256 })
    else found.push(`Discord didn't take the new picture (${reasonOf(res.body, 'avatar')}).`)
  }
  const me = await request({ method: 'GET', path: '/users/@me', botToken })
  const username = z.safeParse(Me, me.body).data?.username
  if (!me.ok || !username) throw new Error(`Discord answered ${me.status}`)
  if (username === row.name) {
    if (row.nick) await nickEverywhere({ botToken, nick: null }).then(() => save({ nick: false }))
  } else {
    const res = await request({ method: 'PATCH', path: '/users/@me', botToken, body: { username: row.name } })
    const limited = res.status === 429 || codeOf(res.body) === 'USERNAME_RATE_LIMIT'
    if (res.ok && row.nick) await nickEverywhere({ botToken, nick: null }).then(() => save({ nick: false }))
    if (!res.ok) {
      found.push(...await nickEverywhere({ botToken, nick: row.name.slice(0, NICK_MAX) }))
      await save({ nick: true })
      if (limited) retryLater({ agentId, ms: retryAfter(res.body) })
      else found.push(`Discord doesn't allow "${row.name}" as a bot's name (${reasonOf(res.body, 'username')}), so its servers show it as a nickname.`)
      log.info({ event: 'discord.username_refused', agent: agentId, limited, reason: reasonOf(res.body, 'username') })
    }
  }
  found.push(...await syncBio({ agentId, botToken }))
  if (found.length) problems.set(agentId, found.join(' '))
}

async function syncBio({ agentId, botToken }: { agentId: string; botToken: string }): Promise<string[]> {
  const record = await recordsService.get({ collection: 'agent', workspace: HOME, id: agentId })
  const bio = z.safeParse(AgentBio, record?.value).data?.bio ?? ''
  const app = await request({ method: 'GET', path: '/applications/@me', botToken })
  const description = z.safeParse(App, app.body).data?.description
  if (!app.ok || description === undefined) throw new Error(`Discord answered ${app.status}`)
  if (description === bio) return []
  const res = await request({ method: 'PATCH', path: '/applications/@me', botToken, body: { description: bio } })
  return res.ok ? [] : [`Discord didn't take the new job (${reasonOf(res.body, 'description')}).`]
}

async function nickEverywhere({ botToken, nick }: { botToken: string; nick: string | null }): Promise<string[]> {
  const guilds = z.safeParse(Guilds, (await request({ method: 'GET', path: '/users/@me/guilds', botToken })).body).data ?? []
  const failed: string[] = []
  for (const guild of guilds) {
    const res = await request({ method: 'PATCH', path: `/guilds/${guild.id}/members/@me`, botToken, body: { nick } })
    if (!res.ok) failed.push(`Its nickname in ${guild.name} didn't change (${reasonOf(res.body)}). In that server, let it change its nickname.`)
  }
  return failed
}

function retryLater({ agentId, ms }: { agentId: string; ms: number }): void {
  retries.set(agentId, setTimeout(() => void discordProfile.sync(agentId), Math.min(ms, MAX_WAIT_MS)).unref())
}

function retryAfter(body: unknown): number {
  const seconds = z.safeParse(Failure, body).data?.retry_after
  return seconds ? Math.ceil(seconds * 1000) : NAME_LIMIT_MS
}

function codeOf(body: unknown): string | undefined {
  return z.safeParse(Failure, body).data?.errors?.username?._errors?.[0]?.code
}

function reasonOf(body: unknown, field?: 'username' | 'avatar' | 'description'): string {
  const failure = z.safeParse(Failure, body).data
  return (field && failure?.errors?.[field]?._errors?.[0]?.message) || failure?.message || 'no reason given'
}

async function request({ method, path, botToken, body }: { method: 'GET' | 'PATCH'; path: string; botToken: string; body?: unknown }): Promise<{ ok: boolean; status: number; body: unknown }> {
  const res = await fetch(`${config.discordApi}${path}`, { method, headers: { authorization: `Bot ${botToken}`, ...body !== undefined && { 'content-type': 'application/json' } }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10_000) })
    .catch((err: unknown) => { throw new Error(messageOf(err).replaceAll(botToken, '…')) })
  return { ok: res.ok, status: res.status, body: await res.json().catch(() => undefined) }
}
