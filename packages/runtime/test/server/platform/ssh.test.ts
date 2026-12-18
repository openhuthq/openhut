import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { config } from '../../../src/server/platform/config.ts'
import { ssh } from '../../../src/server/platform/ssh.ts'

// Stands in for ssh: runs the remote command here, in an empty home.
const on = 'me@203.0.113.7'
const bin = mkdtempSync(join(tmpdir(), 'ssh-'))
writeFileSync(join(bin, 'ssh'), `#!/bin/sh\nfor last; do :; done\nexport HOME=${bin}\nexec perl -e 'use POSIX; setsid(); exec "sh", "-c", $ARGV[0]' "$last"\n`)
chmodSync(join(bin, 'ssh'), 0o755)
process.env.PATH = `${bin}:${process.env.PATH}`
const answer = (request: Record<string, unknown>, body?: string) => ssh.answer({ on, request: { id: 'ag_test', ...request }, body })
const exec = (command: string, timeoutMs?: number) => answer({ cmd: 'exec', command, timeoutMs }) as ReturnType<typeof ssh.run>

test('an agent works in a folder on the machine: env, commands, exit codes and files', async () => {
  await answer({ cmd: 'apply', files: { 'env.sh': 'export GREETING=\'it\'\\\'\'s me\'\n' } })
  assert.deepEqual(await exec('echo "$GREETING"; pwd | grep -c openhut/ag_test/home; echo oops >&2; exit 3'), { output: 'it\'s me\n1\noops\n', code: 3, timedOut: false })
  assert.equal((await exec('SECRET=hunter2; ps -axwwo args= | grep -c "[h]unter2"; true')).output, '0\n', 'a command shows in the process list')
  const body = Buffer.alloc(300_000, 'x').toString('base64')
  await answer({ cmd: 'write', path: 'home/uploads/it\'s big.txt' }, body)
  assert.deepEqual(await answer({ cmd: 'read', path: 'home/uploads/it\'s big.txt' }), { body })
  assert.deepEqual(await answer({ cmd: 'stat', paths: ['home/uploads/it\'s big.txt', 'home/none'] }), { files: [{ path: 'home/uploads/it\'s big.txt', size: 300_000 }] })
  await answer({ cmd: 'delete', paths: ['home/uploads/it\'s big.txt'] })
  assert.deepEqual(await answer({ cmd: 'read', path: 'home/uploads/it\'s big.txt' }), { body: null })
})

test('a command that runs too long is stopped on the machine too', async () => {
  const ran = await exec('echo started; sleep 47; echo ended', 1500)
  assert.equal(ran.timedOut, true)
  assert.equal(ran.output, 'started\n')
  assert.equal((await exec('ps -axo command= | grep -c "^sleep 47$"; true')).output.trim(), '0')
})

test('addresses that could reach this server, its network or ssh options are refused', async () => {
  for (const bad of ['-oProxyCommand=x', 'me@-oProxyCommand=x', 'me@host;id', 'me@127.0.0.1', 'me@169.254.169.254', 'host']) await assert.rejects(ssh.run({ on: bad, script: 'true' }), { status: 400 }, bad)
  const { cloud } = config
  Object.assign(config, { cloud: 'https://cloud.test' })
  try { await assert.rejects(ssh.run({ on: 'me@10.0.0.5', script: 'true' }), /private address/) } finally { Object.assign(config, { cloud }) }
})

test('a team has one key, even when two people ask at once', async () => {
  const [one, two] = await Promise.all([ssh.publicKey(), ssh.publicKey()])
  assert.match(one, /^ssh-ed25519 /)
  assert.equal(one, two)
})
