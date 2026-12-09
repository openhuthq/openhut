import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.OPENHUT_CLOUD = 'https://cloud.example'
process.env.GOOGLE_CLIENT_ID = 'cloud.apps.googleusercontent.com'
process.env.GOOGLE_CLIENT_SECRET = 'cloud-secret'
const { migrate } = await import('../../../src/server/platform/db.ts')
await migrate()
const { orgScope } = await import('../../../src/server/platform/org-scope.ts')
const { settings } = await import('../../../src/server/platform/settings.ts')
const { google } = await import('../../../src/plugins/connections/google.ts')

const clientOf = async () => new URL((await google.beginSignIn({ kind: 'gmail', redirectUri: 'https://cloud.example/oauth/callback', state: 's' })).authorizationUrl).searchParams.get('client_id')

test('on Cloud an org without its own Google client connects with Cloud\'s, and its own wins once saved', async () => {
  await orgScope.run('org_googlec1', async () => {
    assert.equal(await clientOf(), 'cloud.apps.googleusercontent.com')
    await settings.setGoogleClient({ id: 'own.apps.googleusercontent.com', secret: 'own' })
    assert.equal(await clientOf(), 'own.apps.googleusercontent.com')
  })
})

test('on Cloud the Admin settings count Cloud\'s Google client as set, so Connect Gmail skips the OAuth setup form', async () => {
  const { installSettingsService } = await import('../../../src/server/team/install-settings-service.ts')
  const got = await orgScope.run('org_googlec2', () => installSettingsService.get({ actor: { id: 'mem_owner1', email: 'mo@acme.dev', role: 'owner' } }))
  assert.equal(got.google.set, true)
})
