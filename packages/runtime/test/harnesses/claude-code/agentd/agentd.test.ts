import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'

const data = mkdtempSync(join(tmpdir(), 'agentd-cc-'))
for (const dir of ['agents', 'agent-conf']) mkdirSync(join(data, dir))
process.env.OPENHUT_FAKE_SANDBOX = '1'
process.env.AGENTD_DATA = data
const { commands } = await import('../../../../src/agentd/commands.ts')
const { boxes } = await import('../../../../src/agentd/sandbox/memory.ts')

const CLAUDE_FILES = { 'settings.json': '{"model":"sonnet"}\n', 'CLAUDE.md': 'Be kind.\n\n@/opt/data/memories/MEMORY.md\n' }
const HERMES_FILES = { 'config.yaml': 'a', '.env': 'b', 'SOUL.md': 'c', 'auth.json': 'd' }
const apply = (fields: Record<string, unknown>) => commands.apply.run(commands.apply.parse({ net: 7, browser: false, running: true, ...fields }) as never)

test('a Claude Code agent gets its own container: idle, with settings.json and CLAUDE.md mounted read-only and skills where Claude Code looks', async () => {
  const id = 'ag_cchome01'
  assert.deepEqual(await apply({ id, harness: 'claude-code', files: CLAUDE_FILES }), { applied: id, change: 'created' })
  const { spec, running } = boxes.get(id) ?? assert.fail('no box')
  assert.equal(running, true)
  assert.deepEqual([spec.entrypoint, spec.command], ['sleep', ['infinity']])
  assert.equal(spec.labels['openhut.harness'], 'claude-code')
  assert.equal(spec.env.CLAUDE_CONFIG_DIR, '/opt/data/.claude')
  const mounted = Object.fromEntries(spec.mounts.map((mount) => [mount.guest, mount]))
  assert.equal(mounted['/opt/data/.claude/settings.json'].readOnly, true)
  assert.equal(mounted['/opt/data/.claude/CLAUDE.md'].readOnly, true)
  assert.equal(mounted['/opt/data/.claude/skills'].host, join(data, 'agents', id, 'skills'))
  assert.equal(readFileSync(join(data, 'agent-conf', id, 'CLAUDE.md'), 'utf8'), CLAUDE_FILES['CLAUDE.md'])
  assert.deepEqual(await apply({ id, harness: 'claude-code', files: { ...CLAUDE_FILES, 'CLAUDE.md': 'Be brief.\n' } }), { applied: id, change: 'none' })
})

test('switching harness recreates the container, both ways, and a bad harness is refused', async () => {
  const id = 'ag_ccswap01'
  await apply({ id, files: HERMES_FILES })
  assert.equal(boxes.get(id)?.spec.entrypoint, '/opt/hermes/bin/hermes')
  assert.equal((await apply({ id, harness: 'claude-code', files: CLAUDE_FILES })).change, 'created')
  assert.equal(boxes.get(id)?.spec.entrypoint, 'sleep')
  assert.equal((await apply({ id, harness: 'hermes', files: HERMES_FILES })).change, 'created')
  assert.equal(boxes.get(id)?.spec.entrypoint, '/opt/hermes/bin/hermes')
  assert.throws(() => commands.apply.parse({ id, net: 7, harness: 'codex', files: CLAUDE_FILES }), /bad harness/)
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

test('the acp command pipes the socket into the harness process inside the container, and ends with it', async () => {
  const id = 'ag_cchome01'
  const sock = new PassThrough()
  const closed = new Promise((resolve) => sock.on('finish', resolve))
  assert.equal(await commands.acp.run({ id }, { sock, rest: '{"jsonrpc":"2.0"}\n', queue: (work) => work() }), undefined)
  sock.end()
  await closed
})
