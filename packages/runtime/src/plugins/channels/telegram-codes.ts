import { randomBytes } from 'node:crypto'
import { sql } from 'kysely'
import { db } from '../../server/platform/db.ts'
import { newId, seal, sha, unseal } from '../../server/platform/secrets.ts'
import { telegram } from '../../server/integrations/telegram/telegram.ts'

export const CLAIM_MS = 10 * 60_000
export const INVITE_MS = 24 * 60 * 60_000
export const EXPIRED = 'That link expired or was already used. Open the newest one in OpenHut.'
export const welcome = (name: string) => `Hi ${name}, you're in. Ask me anything.`

export type Person = { userId: string; name: string; chatId: number }
type Kind = 'claim' | 'invite'
type Claim = { channelId: string; agentId: string; account: string }
type Data = { channelId: string; agentId: string; kind: Kind; sealed?: string }

const field = (name: keyof Data) => sql<string>`(data::jsonb ->> ${name})`
const codes = () => db.selectFrom('code').where('kind', '=', 'telegram')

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
    const row = await db.deleteFrom('code').where('kind', '=', 'telegram').where('token_hash', '=', sha(code)).where(field('agentId'), '=', agentId).where(field('kind'), '=', kind)
      .returning(['data', 'expires_at']).executeTakeFirst()
    return row && new Date(row.expires_at).getTime() > Date.now() ? { channelId: (JSON.parse(row.data) as Data).channelId } : undefined
  },

  async stop({ channelId, kind }: { channelId: string; kind?: Kind }): Promise<void> {
    let remove = db.deleteFrom('code').where('kind', '=', 'telegram').where(field('channelId'), '=', channelId)
    if (kind) remove = remove.where(field('kind'), '=', kind)
    await remove.execute()
  },
}

async function current(channelId: string): Promise<string | undefined> {
  const linking = await db.selectFrom('channel').select('id').where('id', '=', channelId).where('status', '=', 'linking').executeTakeFirst()
  const row = linking && await codes().select('data').where(field('channelId'), '=', channelId).where(field('kind'), '=', 'claim').where('expires_at', '>', new Date()).executeTakeFirst()
  const sealed = row && (JSON.parse(row.data) as Data).sealed
  return sealed ? unseal(sealed) : undefined
}

async function issue({ channelId, agentId, kind, ms }: { channelId: string; agentId: string; kind: Kind; ms: number }): Promise<string> {
  await db.deleteFrom('code').where('kind', '=', 'telegram').where('expires_at', '<', new Date()).execute()
  if (kind === 'claim') await telegramCodes.stop({ channelId, kind })
  const code = randomBytes(16).toString('base64url')
  const data: Data = { channelId, agentId, kind, ...kind === 'claim' && { sealed: seal(code) } }
  await db.insertInto('code').values({ id: newId('cd'), kind: 'telegram', token_hash: sha(code), data: JSON.stringify(data), expires_at: new Date(Date.now() + ms) }).execute()
  return code
}
