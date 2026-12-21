import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { migrate } from '../../../../src/server/platform/db.ts'
import { config } from '../../../../src/server/platform/config.ts'
import { settings } from '../../../../src/server/platform/settings.ts'
import { providerService } from '../../../../src/plugins/models/provider-service.ts'
import {
  ANTIGRAVITY_FALLBACK_MODELS,
  antigravity,
  antigravityHost,
  antigravitySignIn,
  extractAuthUrl,
  parseAntigravityAuthUrl,
  parseAntigravityLoginResponse,
  parseAntigravityTokenFile,
} from '../../../../src/server/integrations/antigravity/antigravity.ts'

await migrate()

const AUTH_URL = 'https://accounts.google.com/o/oauth2/auth?access_type=offline&client_id=1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com&code_challenge=abc&code_challenge_method=S256&prompt=consent&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&response_type=code&scope=openid&state=state-123'

test('parseAntigravityAuthUrl and parseAntigravityLoginResponse accept raw codes and exact callback URLs only', () => {
  const pending = parseAntigravityAuthUrl(AUTH_URL)
  assert.ok(pending)
  assert.equal(pending.state, 'state-123')
  assert.equal(extractAuthUrl(`Open this link:\n\n  ${AUTH_URL}\n\nThen paste:`)?.authorizationUrl, AUTH_URL)
  assert.equal(parseAntigravityAuthUrl('https://evil.example/o/oauth2/auth?response_type=code&state=s&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback'), undefined)
  assert.equal(parseAntigravityLoginResponse({ pending, input: '4/0AbcDef12345' }), '4/0AbcDef12345')
  const callback = 'https://antigravity.google/oauth-callback?state=state-123&code=4%2F0AbcDef'
  assert.equal(parseAntigravityLoginResponse({ pending, input: callback }), callback)
  assert.equal(parseAntigravityLoginResponse({ pending, input: 'https://antigravity.google/oauth-callback?state=wrong&code=abc' }), undefined)
  assert.equal(parseAntigravityLoginResponse({ pending, input: 'https://other.example/oauth-callback?state=state-123&code=abc' }), undefined)
})

test('parseAntigravityTokenFile reads both nested oauth2 token wrappers and flat token files', () => {
  const wrapped = parseAntigravityTokenFile(JSON.stringify({
    token: {
      access_token: 'ya29.wrapped',
      token_type: 'Bearer',
      refresh_token: '1//wrapped-refresh',
      expiry: '2027-01-01T00:00:00Z',
    },
    auth_method: 'oauth',
    id_token_email: 'mo@example.com',
  }))
  assert.equal(wrapped?.accessToken, 'ya29.wrapped')
  assert.equal(wrapped?.refreshToken, '1//wrapped-refresh')
  assert.equal(wrapped?.expiry, '2027-01-01T00:00:00.000Z')
  assert.equal(wrapped?.email, 'mo@example.com')

  const flat = parseAntigravityTokenFile(JSON.stringify({
    access_token: 'ya29.token',
    refresh_token: '1//refresh',
    expiry: '2027-01-01T00:00:00Z',
    id_token_email: 'user@example.com',
  }))
  assert.equal(flat?.accessToken, 'ya29.token')
  assert.equal(flat?.refreshToken, '1//refresh')
  assert.equal(flat?.expiry, '2027-01-01T00:00:00.000Z')
  assert.equal(flat?.email, 'user@example.com')
  assert.equal(parseAntigravityTokenFile('not json'), undefined)
})

test('antigravityHost resolves an installed binary on PATH', async (t) => {
  const binDir = mkdtempSync(join(tmpdir(), 'ag-path-'))
  const bin = join(binDir, 'antigravity')
  writeFileSync(bin, '#!/bin/sh\necho antigravity\n')
  chmodSync(bin, 0o755)
  const prevBin = config.antigravityHostBin
  const prevPath = config.path
  config.antigravityHostBin = undefined
  config.path = binDir
  t.after(() => {
    config.antigravityHostBin = prevBin
    config.path = prevPath
  })
  assert.equal(await antigravityHost(), bin)
})

test('antigravitySignIn, accessToken refresh and listModels work end to end with a CLI and fake API', async (t) => {
  let refreshCount = 0
  const server = createServer((req, res) => {
    if (req.url === '/v1internal:loadCodeAssist') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ cloudaicompanionProject: 'proj-ag-1' }))
      return
    }
    if (req.url === '/v1internal:fetchAvailableModels') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        models: {
          'gemini-3.1-pro': { displayName: 'Gemini 3.1 Pro', inputTokenLimit: 1_000_000, recommended: true },
          'claude-sonnet-4-6': { displayName: 'Claude Sonnet 4.6', inputTokenLimit: 200_000 },
          'internal-debug': { displayName: 'Internal', isInternal: true },
          'gemini-3.1-flash-image': { displayName: 'Image', inputTokenLimit: 100_000 },
        },
      }))
      return
    }
    res.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  const scriptDir = mkdtempSync(join(tmpdir(), 'ag-fake-cli-'))
  const countFile = join(scriptDir, 'refreshes')
  const fakeCli = join(scriptDir, 'antigravity')
  const futureExpiry = new Date(Date.now() + 3600_000).toISOString()
  writeFileSync(fakeCli, `#!/bin/sh
if [ "$1" = "acp" ] && [ "$2" = "--login" ]; then
  echo "Open this link in a browser to log in with Google:"
  echo "  ${AUTH_URL}"
  read code
  mkdir -p "$HOME/.gemini/antigravity-cli"
  printf '{"token":{"access_token":"ya29.initial","token_type":"Bearer","refresh_token":"1//ref1","expiry":"%s"},"auth_method":"oauth","id_token_email":"dev@example.com"}' "${futureExpiry}" > "$HOME/.gemini/antigravity-cli/antigravity-oauth-token"
  exit 0
fi
if [ "$1" = "usage" ]; then
  echo x >> "${countFile}"
  mkdir -p "$HOME/.gemini/antigravity-cli"
  printf '{"token":{"access_token":"ya29.refreshed","token_type":"Bearer","refresh_token":"1//ref2","expiry":"%s"},"auth_method":"oauth","id_token_email":"dev@example.com"}' "${futureExpiry}" > "$HOME/.gemini/antigravity-cli/antigravity-oauth-token"
  echo '{"status":"SUCCESS"}'
  exit 0
fi
exit 1
`)
  chmodSync(fakeCli, 0o755)

  const prevBin = config.antigravityHostBin
  const prevApi = config.antigravityApi
  config.antigravityHostBin = fakeCli
  config.antigravityApi = baseUrl
  t.after(() => {
    server.close()
    config.antigravityHostBin = prevBin
    config.antigravityApi = prevApi
  })

  const started = await antigravitySignIn.start()
  assert.equal(started.status, 'open')
  assert.equal(started.url, AUTH_URL)
  const secret = await antigravitySignIn.complete({ id: started.id, code: '4/0AbcDef123456' })
  assert.equal(secret.accessToken, 'ya29.initial')
  assert.equal(secret.refreshToken, '1//ref1')
  assert.equal(secret.projectId, 'proj-ag-1')
  assert.equal(secret.email, 'dev@example.com')

  await providerService.signedIn({ id: 'antigravity', secret })
  const listed = await antigravity.listModels()
  assert.deepEqual(listed.map((m) => m.id), ['gemini-3.1-pro', 'claude-sonnet-4-6'])
  assert.equal(listed[0]?.contextLength, 1_000_000)

  await providerService.signedIn({
    id: 'antigravity',
    secret: { ...secret, accessToken: 'ya29.expired', expiry: new Date(Date.now() - 60_000).toISOString() },
  })
  const tokens = await Promise.all([antigravity.accessToken(), antigravity.accessToken(), antigravity.accessToken()])
  assert.deepEqual(tokens, ['ya29.refreshed', 'ya29.refreshed', 'ya29.refreshed'])
  refreshCount = readFileSync(countFile, 'utf8').trim().split('\n').length
  assert.equal(refreshCount, 1)
  assert.equal(settings.antigravityTokens()?.accessToken, 'ya29.refreshed')
  assert.ok(ANTIGRAVITY_FALLBACK_MODELS.length > 0)
})
