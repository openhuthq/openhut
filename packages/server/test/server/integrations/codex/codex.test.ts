import { test } from 'node:test'
import assert from 'node:assert/strict'
import { migrate } from '../../../../src/server/platform/db.ts'
import { codex } from '../../../../src/server/integrations/codex/codex.ts'
import { providerService } from '../../../../src/plugins/models/provider-service.ts'
import { orgScope } from '../../../../src/server/platform/org-scope.ts'
import { settings } from '../../../../src/server/platform/settings.ts'

const jwt = (exp: number) => `h.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.s`
await migrate()

test('an expiring ChatGPT token is refreshed once, and the rotated refresh token is kept', async (t) => {
  const fresh = jwt(Math.floor(Date.now() / 1000) + 3600)
  await providerService.signedIn({ id: 'codex', secret: { accessToken: jwt(Math.floor(Date.now() / 1000) + 60), refreshToken: 'r1', at: new Date().toISOString() } })
  const sent: string[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    sent.push(String(init.body))
    await new Promise((resolve) => setTimeout(resolve, 50))
    return new Response(JSON.stringify({ access_token: fresh, refresh_token: 'r2' }), { status: 200 })
  })
  assert.deepEqual(await Promise.all([codex.accessToken(), codex.accessToken(), codex.accessToken()]), [fresh, fresh, fresh])
  assert.equal(sent.length, 1)
  assert.match(sent[0], /grant_type=refresh_token&refresh_token=r1&client_id=/)
  assert.deepEqual(settings.codexTokens(), { accessToken: fresh, refreshToken: 'r2' })
  assert.equal(await codex.accessToken(), fresh)
  assert.equal(sent.length, 1)
})

test('two teams refreshing at once each get their own ChatGPT token', async (t) => {
  const soon = jwt(Math.floor(Date.now() / 1000) + 60)
  const team = <T>(org: string, fn: () => T) => orgScope.run(org, fn)
  for (const org of ['org_codexa', 'org_codexb']) await team(org, () => providerService.signedIn({ id: 'codex', secret: { accessToken: soon, refreshToken: org, at: new Date().toISOString() } }))
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    await new Promise((resolve) => setTimeout(resolve, 50))
    return Response.json({ access_token: `fresh-${new URLSearchParams(String(init.body)).get('refresh_token')}` })
  })
  assert.deepEqual(await Promise.all(['org_codexa', 'org_codexb'].map((org) => team(org, () => codex.accessToken()))), ['fresh-org_codexa', 'fresh-org_codexb'])
})
