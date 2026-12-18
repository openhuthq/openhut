import { createHash } from 'node:crypto'
import * as z from 'zod/mini'
import { config } from '../../platform/config.ts'
import { db } from '../../platform/db.ts'
import { listen, log } from '../../platform/events.ts'
import { messageOf } from '../../platform/http-error.ts'
import { unseal } from '../../platform/secrets.ts'
import { DiscordSecrets } from './discord.ts'
import { orgScope } from '../../platform/org-scope.ts'

const NAME_LIMIT_MS = 30 * 60_000
const MAX_WAIT_MS = 2 ** 31 - 1
const NICK_MAX = 32
const PICTURE = /^data:image\/(png|jpeg|gif|webp);base64,/
const Me = z.object({ username: z.string() })
const Guilds = z.array(z.object({ id: z.string(), name: z.string() }))
const FieldErrors = z.optional(z.object({ _errors: z.optional(z.array(z.object({ code: z.optional(z.string()), message: z.optional(z.string()) }))) }))
const Failure = z.object({ message: z.optional(z.string()), retry_after: z.optional(z.number()), errors: z.optional(z.object({ username: FieldErrors, avatar: FieldErrors })) })
const problems = new Map<string, string>()
const queues = new Map<string, Promise<void>>()
const retries = new Map<string, NodeJS.Timeout>()

export const discordProfile = {
  start(): void {
    listen(({ name, target }) => {
      const agentId = target?.type === 'agent' ? target.id : target?.agentId
      if (typeof agentId !== 'string') return
      const renamed = name === 'agent.updated' && Array.isArray(target?.fields) && (target.fields.includes('name') || target.fields.includes('face'))
      const connected = /^channel\.(created|updated|linked)$/.test(name) && target?.kind === 'discord'
      if (renamed || connected || name === 'agent.face_saved') void discordProfile.sync(agentId)
      if (name === 'channel.deleted' || name === 'agent.deleted') problems.delete(agentId)
    })
    void orgScope.each(async () => {
      const rows = await db.selectFrom('channel').select('agent_id').where('kind', '=', 'discord').where('status', '=', 'connected').execute()
      await Promise.all(rows.map((row) => discordProfile.sync(row.agent_id)))
    })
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
    .leftJoin('avatar as github', (join) => join.onRef('github.agent_id', '=', 'channel.agent_id').on('github.platform', '=', 'github'))
    .leftJoin('avatar as discord', (join) => join.onRef('discord.agent_id', '=', 'channel.agent_id').on('discord.platform', '=', 'discord'))
    .select(['agent.name', 'agent.face as picture', 'channel.secrets', 'github.sha256', 'github.png', 'discord.sha256 as face', 'discord.nick'])
    .where('channel.agent_id', '=', agentId).where('channel.kind', '=', 'discord').where('channel.status', '=', 'connected').executeTakeFirst()
  problems.delete(agentId)
  if (!row) return
  const botToken = DiscordSecrets.parse(JSON.parse(unseal(row.secrets))).botToken
  const save = ({ face, nick }: { face?: string; nick?: boolean }) => {
    const values = { ...face !== undefined && { sha256: face }, ...nick !== undefined && { nick } }
    return db.insertInto('avatar').values({ agent_id: agentId, platform: 'discord', ...values }).onConflict((conflict) => conflict.columns(['agent_id', 'platform']).doUpdateSet(values)).execute()
  }
  const found: string[] = []
  const avatar = avatarOf(row)
  if (avatar && avatar.sha256 !== row.face) {
    const res = await request({ method: 'PATCH', path: '/users/@me', botToken, body: { avatar: avatar.url } })
    if (res.ok) await save({ face: avatar.sha256 })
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
  if (found.length) problems.set(agentId, found.join(' '))
}

function avatarOf(row: { picture: string | null; sha256: string | null; png: string | null }): { url: string; sha256: string } | undefined {
  if (row.picture && PICTURE.test(row.picture)) return { url: row.picture, sha256: createHash('sha256').update(row.picture).digest('hex') }
  return row.sha256 && row.png ? { url: `data:image/png;base64,${row.png}`, sha256: row.sha256 } : undefined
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

function reasonOf(body: unknown, field?: 'username' | 'avatar'): string {
  const failure = z.safeParse(Failure, body).data
  return (field && failure?.errors?.[field]?._errors?.[0]?.message) || failure?.message || 'no reason given'
}

async function request({ method, path, botToken, body }: { method: 'GET' | 'PATCH'; path: string; botToken: string; body?: unknown }): Promise<{ ok: boolean; status: number; body: unknown }> {
  const res = await fetch(`${config.discordApi}${path}`, { method, headers: { authorization: `Bot ${botToken}`, ...body !== undefined && { 'content-type': 'application/json' } }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10_000) })
    .catch((err: unknown) => { throw new Error(messageOf(err).replaceAll(botToken, '…')) })
  return { ok: res.ok, status: res.status, body: await res.json().catch(() => undefined) }
}
