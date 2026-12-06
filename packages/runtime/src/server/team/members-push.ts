import { adminToken } from '../admin/admin-token.ts'
import { publicAddress } from '../platform/address.ts'
import { config } from '../platform/config.ts'
import { db } from '../platform/db.ts'
import { listen, log } from '../platform/events.ts'
import { messageOf } from '../platform/http-error.ts'
import { settings } from '../platform/settings.ts'

const TIMEOUT_MS = 10_000
const CHANGES = new Set(['person.joined', 'person.removed', 'person.role_changed', 'setup.completed', 'owner.reset', 'security.updated', 'hosting.changed'])

let queue: Promise<void> = Promise.resolve()

export const membersPush = {
  start(): void {
    listen(({ name }) => { if (CHANGES.has(name) && config.cloudUrl) membersPush.soon() })
    if (config.cloudUrl) membersPush.soon()
  },

  soon(): void {
    queue = queue.then(push).catch((err: unknown) => log.warn({ event: 'members.push_failed', error: messageOf(err) }))
  },

  async members(): Promise<{ email: string; role: string }[]> {
    return db.selectFrom('person').select(['email', 'role']).where('removed_at', 'is', null).orderBy('email').execute()
  },
}

async function push(): Promise<void> {
  const token = adminToken.current()
  if (!config.cloudUrl || !token) return
  const res = await fetch(`${config.cloudUrl}/api/installs/members`, {
    method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS),
    body: JSON.stringify({ address: publicAddress(), name: settings.teamName() ?? null, members: await membersPush.members() }),
  })
  if (!res.ok) throw new Error(`the control plane answered ${res.status}`)
  log.info({ event: 'members.pushed' })
}
