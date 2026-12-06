import { splitModelKey, type ProviderId } from '@openhut/common/models/provider.ts'
import { db } from '../platform/db.ts'
import { seal, unseal } from '../platform/secrets.ts'
import { HttpError } from '../platform/http-error.ts'
import { threadService } from '../threads/thread-service.ts'
import { asks } from '../../core/asks.ts'
import { APP_PLATFORM } from '../../core/plugin.ts'
import { providers } from './providers/index.ts'
import { providerService } from './provider-service.ts'

export type Plan = 'claude' | 'codex'
export type Source =
  | { source: 'subscription'; provider: Plan; personId: string }
  | { source: 'organization'; provider: ProviderId }
  | { source: 'credits'; provider: ProviderId; consented: boolean }

const PLANS: Partial<Record<ProviderId, Plan>> = { claude: 'claude', codex: 'codex' }

export const subscriptions = {
  async set({ personId, provider, token }: { personId: string; provider: Plan; token: string }): Promise<void> {
    await db.insertInto('subscription').values({ person_id: personId, provider, secret: seal(token) })
      .onConflict((oc) => oc.columns(['person_id', 'provider']).doUpdateSet({ secret: seal(token), created_at: new Date() })).execute()
  },

  async remove({ personId, provider }: { personId: string; provider: Plan }): Promise<void> {
    await db.deleteFrom('subscription').where('person_id', '=', personId).where('provider', '=', provider).execute()
  },

  async list({ personId }: { personId: string }): Promise<{ provider: Plan; createdAt: string }[]> {
    const rows = await db.selectFrom('subscription').select(['provider', 'created_at']).where('person_id', '=', personId).orderBy('provider').execute()
    return rows.map((row) => ({ provider: row.provider, createdAt: new Date(row.created_at).toISOString() }))
  },

  async token({ personId, provider }: { personId: string; provider: Plan }): Promise<string | undefined> {
    const row = await db.selectFrom('subscription').select('secret').where('person_id', '=', personId).where('provider', '=', provider).executeTakeFirst()
    return row ? unseal(row.secret) : undefined
  },
}

export async function threadOwner(threadId: string): Promise<string | undefined> {
  const thread = await db.selectFrom('chat_thread').select(['id', 'agent_id', 'key']).where('id', '=', threadId).executeTakeFirst()
  const routine = thread?.key?.startsWith('routine:') ? thread.key.slice('routine:'.length) : undefined
  const source = routine
    ? await db.selectFrom('inbox_source').select(['created_by']).where('id', '=', routine).executeTakeFirst()
    : await db.selectFrom('inbox_thread').innerJoin('inbox_source', 'inbox_source.id', 'inbox_thread.source_id').select('inbox_source.created_by').where('inbox_thread.thread_id', '=', threadId).executeTakeFirst()
  if (source?.created_by) return source.created_by
  const first = thread && !source ? await db.selectFrom('thread_member').innerJoin('person', 'person.email', 'thread_member.email').select('person.id').where('thread_member.thread_id', '=', threadId)
    .where('person.removed_at', 'is', null).orderBy('thread_member.joined_at').executeTakeFirst() : undefined
  if (first) return first.id
  const agentId = thread?.agent_id ?? threadId
  const owner = await db.selectFrom('agent').innerJoin('person', 'person.email', 'agent.owner').select('person.id').where('agent.id', '=', agentId).where('person.removed_at', 'is', null).executeTakeFirst()
  return owner?.id
}

export async function turnOwner(agentId: string): Promise<{ threadId: string; personId?: string } | undefined> {
  const turn = threadService.turnOf(agentId)
  return turn && { threadId: turn.threadId, personId: await threadOwner(turn.threadId) }
}

export async function serve({ model, threadId }: { model: string; threadId?: string }): Promise<Source | undefined> {
  const provider = splitModelKey(model)?.provider
  if (!provider) return undefined
  const plan = PLANS[provider]
  const personId = threadId ? await threadOwner(threadId) : undefined
  if (plan && personId && await subscriptions.token({ personId, provider: plan })) return { source: 'subscription', provider: plan, personId }
  if (!providers[provider].connected()) return undefined
  if (!providerService.credits(provider)) return { source: 'organization', provider }
  return { source: 'credits', provider, consented: !threadId || await consented(threadId) }
}

export async function consented(threadId: string): Promise<boolean> {
  return !!await db.selectFrom('credit_consent').select('thread_id').where('thread_id', '=', threadId).executeTakeFirst()
}

export async function consent({ threadId, personId }: { threadId: string; personId: string }): Promise<void> {
  await db.insertInto('credit_consent').values({ thread_id: threadId, person_id: personId }).onConflict((oc) => oc.column('thread_id').doNothing()).execute()
}

export async function planToken({ agentId, provider }: { agentId: string; provider: Plan }): Promise<string | undefined> {
  const personId = (await turnOwner(agentId))?.personId
  return personId ? subscriptions.token({ personId, provider }) : undefined
}

export async function requireCredits({ agentId, provider }: { agentId: string; provider: ProviderId }): Promise<void> {
  if (!providerService.credits(provider)) return
  const turn = threadService.turnOf(agentId)
  if (!turn || await consented(turn.threadId)) return
  await asks.create({ agentId, kind: 'use_credits', input: { threadId: turn.threadId }, description: 'No plan or team key covers this model, so the next step uses OpenHut credits.', origin: { platform: APP_PLATFORM, chat_id: turn.threadId } })
  throw new HttpError(402, 'This thread needs a yes before it uses OpenHut credits. Tell the person in one line that it waits for them in OpenHut, then stop.')
}
