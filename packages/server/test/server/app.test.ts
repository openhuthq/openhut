import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, statSync } from 'node:fs'
import { get } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

test('in local mode the server listens on a socket only its own user can open, stamps its build on every answer, and still answers the old /api/agents paths', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'oh-sock-'))
  const socket = join(dir, 'app.sock')
  const child = spawn(process.execPath, ['--no-node-snapshot', new URL('../../src/server/app.ts', import.meta.url).pathname], { env: { ...process.env, OPENHUT_DATA: dir, OPENHUT_SOCKET: socket }, stdio: 'ignore' })
  try {
    const answered = (path = '/health') => new Promise<string | false>((done) => get({ socketPath: socket, path }, (res) => done(res.resume() && String(res.headers['x-openhut-build']))).on('error', () => done(false)))
    const end = Date.now() + 60_000
    while (!(await answered())) {
      assert.equal(child.exitCode ?? child.signalCode, null, 'the server stopped before it answered')
      assert.ok(Date.now() < end, 'the server did not answer within a minute')
      await sleep(100)
    }
    assert.equal(statSync(socket).mode & 0o777, 0o600)
    const build = await answered()
    assert.ok(build && build !== 'undefined')
    assert.equal(await answered('/api/nothing-here'), build)
    const status = (path: string) => new Promise<number>((done) => get({ socketPath: socket, path }, (res) => done(res.resume() && res.statusCode || 0)).on('error', () => done(0)))
    for (const path of ['/api/agents/ag_x/memory', '/api/bots/ag_x/memory']) assert.equal(await status(path), 404)
    assert.notEqual(await status('/api/memory'), 404)
    for (const [old, now] of [['/api/agents', '/api/bots'], ['/api/agent-keys?agentId=ag_x', '/api/bot-keys?agentId=ag_x']]) {
      assert.notEqual(await status(now), 404, now)
      assert.equal(await status(old), await status(now), old)
    }
  } finally {
    child.kill('SIGKILL')
  }
})
