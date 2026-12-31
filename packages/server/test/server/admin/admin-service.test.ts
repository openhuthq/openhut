import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { adminService } from '../../../src/server/admin/admin-service.ts'
import { config } from '../../../src/server/platform/config.ts'
import { migrate } from '../../../src/server/platform/db.ts'
import { orgScope } from '../../../src/server/platform/org-scope.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { addPeople } from '../people.ts'

const actor = { id: 'usr_aaaaaaaa', email: 'owner@example.com', role: 'owner' as const }
await migrate()
await addPeople({ id: actor.id, email: actor.email, role: 'owner' })

test('a server install reads the latest release from the site; a desktop install never does', async (t) => {
  const site = createServer((_req, res) => res.end('#!/bin/sh\nOPENHUT_BUILD="9.9.9"\n')).listen(0, '127.0.0.1')
  await once(site, 'listening')
  const { releaseUrl, installKind } = config
  t.after(() => { site.close(); Object.assign(config, { releaseUrl, installKind }) })
  config.releaseUrl = `http://127.0.0.1:${(site.address() as AddressInfo).port}`
  assert.equal(config.installKind, 'server')
  assert.equal(await adminService.latestBuild(), '9.9.9')
  config.installKind = 'mac'
  assert.equal(await adminService.latestBuild(), null)
})

test('a pasted seat token connects Claude on this install', async () => {
  await adminService.update({ actor, patch: { seatToken: 'sk-ant-oat01-the-seat-token-for-this-test' } })
  assert.equal(settings.seatToken(), 'sk-ant-oat01-the-seat-token-for-this-test')
  assert.equal((await adminService.status()).seat.set, true)
})

test('on cloud only admins of the updates org get the Updates admin page', async (t) => {
  const { cloud, cloudUpdates } = config
  t.after(() => Object.assign(config, { cloud, cloudUpdates }))
  Object.assign(config, { cloud: 'https://cloud.test', cloudUpdates: 'ops' })
  orgScope.remember({ id: 'org_opswait1', slug: 'ops' })
  orgScope.remember({ id: 'org_elsewt1', slug: 'elsewhere' })
  assert.equal(await orgScope.run('org_opswait1', async () => (await adminService.status()).updates), true)
  assert.equal(await orgScope.run('org_elsewt1', async () => (await adminService.status()).updates), false)
})
