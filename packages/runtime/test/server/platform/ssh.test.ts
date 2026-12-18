import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { config } from '../../../src/server/platform/config.ts'
import { ssh } from '../../../src/server/platform/ssh.ts'

// Stands in for ssh: runs the remote command here, in an empty home. Containers are real, so these need Docker.
const on = 'me@203.0.113.7'
const bin = realpathSync(mkdtempSync(join(tmpdir(), 'ssh-')))
writeFileSync(join(bin, 'ssh'), `#!/bin/sh\nfor last; do :; done\nexport HOME=${bin}\nexec perl -e 'use POSIX; setsid(); exec "sh", "-c", $ARGV[0]' "$last"\n`)
chmodSync(join(bin, 'ssh'), 0o755)
process.env.PATH = `${bin}:${process.env.PATH}`
Object.assign(config, { computerImage: process.env.OPENHUT_COMPUTER_IMAGE ?? 'debian:stable-slim' })
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
const skip = (() => { try { docker('version'); return false } catch { return 'Docker is not running' } })()
const one = `ag_t${process.pid}a`
const two = `ag_t${process.pid}b`
after(() => { if (!skip) for (const id of [one, two]) try { docker('rm', '-f', `openhut-${id}`) } catch { /* already gone */ } })
const answer = ({ id = one, body, ...request }: Record<string, unknown> & { body?: string }) => ssh.answer({ on, request: { id, ...request }, body })
const exec = (command: string, { id = one, timeoutMs }: { id?: string; timeoutMs?: number } = {}) => answer({ id, cmd: 'exec', command, timeoutMs }) as ReturnType<typeof ssh.run>

test('an agent works in its own container: env, commands, exit codes and files', { skip }, async () => {
  await answer({ cmd: 'apply', files: { 'env.sh': 'export GREETING=\'it\'\\\'\'s me\'\n' } })
  assert.deepEqual(await exec(`echo "$GREETING"; pwd; echo oops >&2; exit 3`), { output: `it's me\n${bin}/openhut/${one}/home\noops\n`, code: 3, timedOut: false })
  const listing = exec('SECRET=hunter2; sleep 1')
  await new Promise((resolve) => setTimeout(resolve, 700))
  assert.equal(execFileSync('sh', ['-c', 'ps -axwwo args= | grep -c "[h]unter2" || true'], { encoding: 'utf8' }).trim(), '0', 'a command shows in the process list')
  await listing
  const body = Buffer.alloc(300_000, 'x').toString('base64')
  await answer({ cmd: 'write', path: 'home/uploads/it\'s big.txt', body })
  assert.deepEqual(await answer({ cmd: 'read', path: 'home/uploads/it\'s big.txt' }), { body })
  assert.deepEqual(await answer({ cmd: 'stat', paths: ['home/uploads/it\'s big.txt', 'home/none'] }), { files: [{ path: 'home/uploads/it\'s big.txt', size: 300_000 }] })
  await answer({ cmd: 'delete', paths: ['home/uploads/it\'s big.txt'] })
  assert.deepEqual(await answer({ cmd: 'read', path: 'home/uploads/it\'s big.txt' }), { body: null })
})

test('a command that runs too long is stopped inside the container too', { skip }, async () => {
  const ran = await exec('echo started; sleep 47; echo ended', { timeoutMs: 1500 })
  assert.deepEqual(ran, { output: 'started\n', code: ran.code, timedOut: true })
  assert.deepEqual(((await answer({ cmd: 'top' })) as { processes: string[] }).processes.filter((name) => name === 'sleep').length, 1)
  assert.deepEqual(await exec('exit 124'), { output: '', code: 124, timedOut: false })
})

test('two agents on one computer can\'t see each other, and stopping one leaves the other running', { skip }, async () => {
  assert.equal((await exec('echo private > note.txt', { id: two })).code, 0)
  const other = `${bin}/openhut/${two}/home/note.txt`
  assert.notEqual((await exec(`cat ${other}`)).code, 0)
  assert.equal((await exec(`ls ${bin}/openhut`)).output.trim(), one)
  writeFileSync(join(bin, 'host-secret'), 'host')
  symlinkSync(other, join(bin, 'openhut', one, 'home', 'peek'))
  symlinkSync(join(bin, 'host-secret'), join(bin, 'openhut', one, 'home', 'host'))
  assert.deepEqual(await answer({ cmd: 'read', path: 'home/peek' }), { body: null })
  assert.deepEqual(await answer({ cmd: 'read', path: 'home/host' }), { body: null })
  const running = exec('sleep 2; echo finished', { id: two })
  await answer({ cmd: 'pause' })
  assert.equal(docker('inspect', '-f', '{{.State.Running}}', `openhut-${one}`), 'false')
  assert.equal((await running).output, 'finished\n')
  const woken = await Promise.all([exec('echo a'), exec('echo b')])
  assert.deepEqual(woken.map(({ output }) => output), ['a\n', 'b\n'])
  await answer({ cmd: 'rm' })
  assert.equal(docker('ps', '-aq', '--filter', `name=openhut-${one}`), '')
  assert.equal((await exec('cat note.txt', { id: two })).output, 'private\n')
})

test('connecting checks Docker, and says so when the user can\'t use it', { skip }, async () => {
  const { name } = await ssh.check(on)
  assert.ok(name)
  writeFileSync(join(bin, 'docker'), '#!/bin/sh\nexit 1\n')
  chmodSync(join(bin, 'docker'), 0o755)
  try { await assert.rejects(ssh.check(on), { status: 409, message: 'We reached this computer, but me can\'t use Docker. Install Docker or add me to the docker group, then try again.' }) } finally { execFileSync('rm', [join(bin, 'docker')]) }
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
