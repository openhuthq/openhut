import { randomBytes } from 'node:crypto'
import { db } from '../platform/db.ts'
import { seal, sha, unseal } from '../platform/secrets.ts'
import { telegram } from '../integrations/telegram/telegram.ts'

export const CLAIM_MS = 10 * 60_000
export const INVITE_MS = 24 * 60 * 60_000
export const EXPIRED = 'That link expired or was already used. Open the newest one in OpenHut.'
export const welcome = (name: string) => `Hi ${name}, you're in. Ask me anything.`

export type Person = { userId: string; name: string; chatId: number }
type Kind = 'claim' | 'invite'
type Claim = { channelId: string; agentId: string; account: string }

export const telegramCodes = {
  async claim(claim: Claim): Promise<string> {
    const code = await current(claim.channelId) ?? await issue({ channelId: claim.channelId, agentId: claim.agentId, kind: 'claim', ms: CLAIM_MS })
    return telegram.startLink({ account: claim.account, code })
  },

  async invite({ channelId, agentId, account }: { channelId: string; agentId: string; account: string }): Promise<{ url: string; expiresAt: string }> {
    const code = await issue({ channelId, agentId, kind: 'invite', ms: INVITE_MS })
    return { url: telegram.startLink({ account, code }), expiresAt: new Date(Date.now() + INVITE_MS).toISOString() }
  },

  async take({ code, agentId, kind }: { code: string; agentId: string; kind: Kind }): Promise<{ channelId: string } | undefined> {
    const row = await db.deleteFrom('telegram_code').where('hash', '=', sha(code)).where('agent_id', '=', agentId).where('kind', '=', kind).returning(['channel_id', 'expires_at']).executeTakeFirst()
    return row && new Date(row.expires_at).getTime() > Date.now() ? { channelId: row.channel_id } : undefined
  },

  async stop({ channelId, kind }: { channelId: string; kind?: Kind }): Promise<void> {
    let remove = db.deleteFrom('telegram_code').where('channel_id', '=', channelId)
    if (kind) remove = remove.where('kind', '=', kind)
    await remove.execute()
  },

}

async function current(channelId: string): Promise<string | undefined> {
  const row = await db.selectFrom('telegram_code as t').innerJoin('channel as c', 'c.id', 't.channel_id').select('t.sealed')
    .where('t.channel_id', '=', channelId).where('t.kind', '=', 'claim').where('t.expires_at', '>', new Date()).where('c.status', '=', 'linking').executeTakeFirst()
  return row?.sealed ? unseal(row.sealed) : undefined
}

async function issue({ channelId, agentId, kind, ms }: { channelId: string; agentId: string; kind: Kind; ms: number }): Promise<string> {
  await db.deleteFrom('telegram_code').where('expires_at', '<', new Date()).execute()
  if (kind === 'claim') await db.deleteFrom('telegram_code').where('channel_id', '=', channelId).where('kind', '=', 'claim').execute()
  const code = randomBytes(16).toString('base64url')
  await db.insertInto('telegram_code').values({ hash: sha(code), channel_id: channelId, agent_id: agentId, kind, sealed: kind === 'claim' ? seal(code) : null, expires_at: new Date(Date.now() + ms) }).execute()
  return code
}
