import { CONNECTION_TITLES } from '@openhut/common/connections/connection.ts'
import { asks } from '../../core/asks.ts'
import { github } from './broker.ts'
import { connectionService } from '../connections/connection-service.ts'
import { db } from '../../server/platform/db.ts'
import { listen, log } from '../../server/platform/events.ts'
import { messageOf } from '../../server/platform/http-error.ts'
import type { Caller } from '../../server/team/identity.ts'
import { orgScope } from '../../server/platform/org-scope.ts'

const POLL_MS = 60_000
const WAIT_MS = 7 * 24 * 60 * 60_000

type Wait = { actor: Caller; permissions: unknown; known: number[] }

const waits = () => db.selectFrom('code').where('kind', '=', 'github_install')
const drop = (askId: string) => db.deleteFrom('code').where('kind', '=', 'github_install').where('id', '=', askId).execute()

export const installWaits = {
  async add({ askId, actor, permissions }: { askId: string; actor: Caller; permissions: unknown }): Promise<void> {
    const known = (await github.installations()).map((each) => each.installationId)
    const data = JSON.stringify({ actor, permissions: permissions ?? {}, known } satisfies Wait)
    await db.insertInto('code').values({ id: askId, kind: 'github_install', data, expires_at: new Date(Date.now() + WAIT_MS) })
      .onConflict((conflict) => conflict.column('id').doUpdateSet({ data })).execute()
  },

  async waiting({ askIds }: { askIds: string[] }): Promise<{ askId: string; since: string }[]> {
    if (!askIds.length) return []
    const rows = await waits().select(['id', 'created_at']).where('id', 'in', askIds).execute()
    return rows.map((row) => ({ askId: row.id, since: new Date(row.created_at).toISOString() }))
  },

  async poll(): Promise<void> {
    await db.deleteFrom('code').where('kind', '=', 'github_install').where('expires_at', '<', new Date()).execute()
    const rows = await db.selectFrom('code').where('code.kind', '=', 'github_install').innerJoin('ask', 'ask.id', 'code.id').select(['code.id', 'code.data', 'ask.status']).execute()
    if (!rows.length || !github.app()) return
    const installations = await github.installations()
    for (const row of rows) {
      const wait = JSON.parse(row.data) as Wait
      const fresh = installations.find((each) => !wait.known.includes(each.installationId))
      if (row.status !== 'open') await drop(row.id)
      if (row.status !== 'open' || !fresh) continue
      const { config, account } = await github.installed(fresh.installationId)
      const connection = await connectionService.save({ actor: wait.actor, kind: 'github', name: CONNECTION_TITLES.github, config, account, signIn: false })
      await drop(row.id)
      await asks.approve({ actor: wait.actor, id: row.id, answer: { connectionId: connection.id, permissions: wait.permissions } })
    }
  },

  start(): void {
    listen((event) => {
      if (event.name !== 'github.install_requested' || event.target?.type !== 'ask' || !event.actor) return
      const actor = event.actor as Caller
      void installWaits.add({ askId: event.target.id, actor, permissions: event.properties?.permissions }).catch((err: unknown) => log.warn({ event: 'github.install_wait_failed', error: messageOf(err) }))
    })
    setInterval(() => { void orgScope.each(() => installWaits.poll()).catch((err: unknown) => log.warn({ event: 'github.install_poll_failed', error: messageOf(err) })) }, POLL_MS).unref()
  },
}
