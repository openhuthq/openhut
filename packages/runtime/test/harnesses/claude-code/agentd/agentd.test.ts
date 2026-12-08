import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createWebSocketStream, WebSocket } from 'ws'

const data = mkdtempSync(join(tmpdir(), 'agentd-cc-'))
for (const dir of ['agents', 'agent-conf']) mkdirSync(join(data, dir))
process.env.OPENHUT_FAKE_SANDBOX = '1'
process.env.AGENTD_DATA = data
const { commands } = await import('../../../../src/agentd/commands.ts')
const { boxes } = await import('../../../../src/agentd/sandbox/memory.ts')

const CLAUDE_FILES = { 'settings.json': '{"model":"sonnet"}\n', 'CLAUDE.md': 'Be kind.\n\n@/opt/data/memories/MEMORY.md\n' }
const HERMES_FILES = { 'config.yaml': 'a', '.env': 'b', 'SOUL.md': 'c', 'auth.json': 'd' }
const apply = (fields: Record<string, unknown>) => commands.apply.run(commands.apply.parse({ net: 7, browser: false, running: true, ...fields }) as never)

test('a Claude Code agent gets its own container: the ACP bridge, with settings.json and CLAUDE.md mounted read-only and skills where Claude Code looks', async () => {
  const id = 'ag_cchome01'
  assert.deepEqual(await apply({ id, harness: 'claude-code', files: CLAUDE_FILES }), { applied: id, change: 'created' })
  const { spec, running } = boxes.get(id) ?? assert.fail('no box')
  assert.equal(running, true)
  assert.deepEqual([spec.entrypoint, spec.command.slice(0, 2)], ['node', ['/opt/acp-bridge.mjs', '/opt/data/.claude/settings.json']])
  assert.equal(spec.labels['openhut.harness'], 'claude-code')
  assert.equal(spec.env.CLAUDE_CONFIG_DIR, '/opt/data/.claude')
  const mounted = Object.fromEntries(spec.mounts.map((mount) => [mount.guest, mount]))
  assert.equal(mounted['/opt/data/.claude/settings.json'].readOnly, true)
  assert.equal(mounted['/opt/data/.claude/CLAUDE.md'].readOnly, true)
  assert.equal(mounted['/opt/data/.claude/skills'].host, join(data, 'agents', id, 'skills'))
  assert.equal(readFileSync(join(data, 'agent-conf', id, 'CLAUDE.md'), 'utf8'), CLAUDE_FILES['CLAUDE.md'])
  assert.deepEqual(await apply({ id, harness: 'claude-code', files: { ...CLAUDE_FILES, 'CLAUDE.md': 'Be brief.\n' } }), { applied: id, change: 'none' })
})

test('a Codex agent gets the same bridge, running codex-acp with its config read-only in CODEX_HOME', async () => {
  const id = 'ag_cxhome01'
  const files = { 'openhut.json': '{"env":{}}\n', 'config.toml': 'model = "gpt-5.5"\n', 'AGENTS.md': 'Be kind.\n' }
  assert.deepEqual(await apply({ id, harness: 'codex', files }), { applied: id, change: 'created' })
  const { spec } = boxes.get(id) ?? assert.fail('no box')
  assert.deepEqual([spec.entrypoint, spec.command], ['node', ['/opt/acp-bridge.mjs', '/opt/data/.codex/openhut.json', '/opt/codex-acp/codex-acp']])
  assert.equal(spec.env.CODEX_HOME, '/opt/data/.codex')
  const mounted = Object.fromEntries(spec.mounts.map((mount) => [mount.guest, mount]))
  assert.equal(mounted['/opt/data/.codex/config.toml'].readOnly, true)
  assert.equal(readFileSync(join(data, 'agent-conf', id, 'AGENTS.md'), 'utf8'), files['AGENTS.md'])
})

test('switching harness recreates the container, both ways, and a bad harness is refused', async () => {
  const id = 'ag_ccswap01'
  await apply({ id, files: HERMES_FILES })
  assert.equal(boxes.get(id)?.spec.entrypoint, '/opt/hermes/bin/hermes')
  assert.equal((await apply({ id, harness: 'claude-code', files: CLAUDE_FILES })).change, 'created')
  assert.equal(boxes.get(id)?.spec.entrypoint, 'node')
  assert.equal((await apply({ id, harness: 'hermes', files: HERMES_FILES })).change, 'created')
  assert.equal(boxes.get(id)?.spec.entrypoint, '/opt/hermes/bin/hermes')
  assert.throws(() => commands.apply.parse({ id, net: 7, harness: 'nope', files: CLAUDE_FILES }), /bad harness/)
  assert.throws(() => commands.apply.parse({ id, net: 7, harness: 'claude-code', files: HERMES_FILES }), /settings.json/)
})

test('an ACP session id is kept per session key in the agent\'s conf, and the oldest are dropped past the limit', async () => {
  const id = 'ag_ccsess01'
  const session = (fields: Record<string, unknown>) => commands['acp-session'].run(commands['acp-session'].parse({ id, ...fields }) as never)
  assert.deepEqual(await session({ key: 'th_one' }), { session: null })
  assert.deepEqual(await session({ key: 'th_one', set: '4b433033-c510-4f9b-83c9-a819764e19de' }), { session: '4b433033-c510-4f9b-83c9-a819764e19de' })
  assert.deepEqual(await session({ key: 'th_one' }), { session: '4b433033-c510-4f9b-83c9-a819764e19de' })
  assert.deepEqual(await session({ key: 'th_two' }), { session: null })
  for (let n = 0; n < 1000; n++) await session({ key: `th_${n}`, set: `s-${n}` })
  assert.deepEqual(await session({ key: 'th_one' }), { session: null })
  assert.deepEqual(await session({ key: 'th_999' }), { session: 's-999' })
  assert.throws(() => commands['acp-session'].parse({ id, key: 'th_one', set: '../etc' }), /bad session id/)
})

test('the ACP bridge pipes a signed-in WebSocket into a fresh harness process and refuses anyone else', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'acp-bridge-'))
  const port = 20000 + Math.floor(Math.random() * 20000)
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ env: { API_SERVER_KEY: 'k1', API_SERVER_HOST: '127.0.0.1', API_SERVER_PORT: String(port) } }))
  const bridge = spawn('node', [fileURLToPath(new URL('../../../../../../install/acp-bridge.mjs', import.meta.url)), join(dir, 'settings.json'), 'cat'], { stdio: 'ignore' })
  try {
    for (let i = 0; i < 50 && (await fetch(`http://127.0.0.1:${port}/health`).catch(() => null)) === null; i++) await wait(100)
    assert.equal((await fetch(`http://127.0.0.1:${port}/health`)).status, 401)
    assert.equal((await fetch(`http://127.0.0.1:${port}/health`, { headers: { authorization: 'Bearer k1' } })).status, 200)
    const refused = new WebSocket(`ws://127.0.0.1:${port}/acp`, { headers: { authorization: 'Bearer nope' } })
    assert.equal(await new Promise((resolve) => refused.once('unexpected-response', (_req, res) => resolve(res.statusCode))), 401)
    const ws = new WebSocket(`ws://127.0.0.1:${port}/acp`, { headers: { authorization: 'Bearer k1' } })
    const stream = createWebSocketStream(ws)
    const big = `${'x'.repeat(100_000)}\n`
    stream.write('{"jsonrpc":"2.0"}\n')
    stream.write(big)
    let got = ''
    for await (const chunk of stream) {
      got += String(chunk)
      if (got.length >= big.length + 18) break
    }
    assert.equal(got, `{"jsonrpc":"2.0"}\n${big}`)
    stream.destroy()
  } finally {
    bridge.kill()
  }
})
