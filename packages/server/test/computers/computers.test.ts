import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import Fastify from 'fastify'
import websocket from '@fastify/websocket'
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod'
import { BOT_HOME as SHARED_HOME } from '@openhut/common/threads/thread.ts'
import { BOT_HOME } from '@openhut/runtime/contract.ts'
import { WebSocket } from 'ws'

const data = mkdtempSync(join(tmpdir(), 'openhut-home-'))
Object.assign(process.env, { OPENHUT_FAKE_SANDBOX: '1', AGENTD_DATA: data })
delete process.env.AGENTD_SOCK
const { config } = await import('../../src/server/platform/config.ts')
const { db, migrate } = await import('../../src/server/platform/db.ts')
const { answerErrors } = await import('../../src/server/platform/http-error.ts')
const { orgScope } = await import('../../src/server/platform/org-scope.ts')
const { enforceSecurity } = await import('../../src/server/platform/security.ts')
const { gatewayToken, seal } = await import('../../src/server/platform/secrets.ts')
const { settings } = await import('../../src/server/platform/settings.ts')
const { gatewayOf } = await import('../../src/core/bot.ts')
const { botService } = await import('../../src/server/bots/bot-service.ts')
const { agentd, containerStates, forgetStates, portOf } = await import('../../src/computers/runtime.ts')
const { computers } = await import('../../src/computers/computers.ts')
const { link } = await import('../../src/computers/link.ts')
const { connectController } = await import('../../src/computers/routes.ts')
const { addPeople } = await import('../server/people.ts')
type Caller = import('../../src/server/team/identity.ts').Caller

const MAIN = fileURLToPath(new URL('../../../runtime/src/main.ts', import.meta.url))
const IMAGE = `ghcr.io/example/runtime@sha256:${'a'.repeat(64)}`
const away = mkdtempSync(join(tmpdir(), 'openhut-away-'))
const boss = { id: 'usr_boss', email: 'boss@example.com', role: 'owner' } as Caller
const member = { id: 'usr_mem', email: 'mem@example.com', role: 'member' } as Caller
const app = Fastify().withTypeProvider<ZodTypeProvider>()
let origin = ''
let runtime: ChildProcess | undefined

const codeIn = (command: string): string => /ohc_[\w-]+$/.exec(command)![0]
const joined = (body: object) => fetch(`${origin}/connect/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: '', name: 'studio', cpus: 8, memoryGb: 16, ...body }) })
const stateOf = async () => (await computers.list())[0]?.state
async function until(check: () => Promise<boolean> | boolean): Promise<void> {
  for (let tries = 0; tries < 300; tries++) {
    if (await check()) return
    await wait(50)
  }
  throw new Error('it never happened')
}
function start(): void {
  runtime = spawn(process.execPath, [MAIN], { stdio: 'inherit', env: { PATH: process.env.PATH, OPENHUT_SERVER: origin, OPENHUT_FAKE_SANDBOX: '1', AGENTD_DATA: away, OPENHUT_READY: join(away, 'ready'), OPENHUT_SETUP: '1' } })
}

before(async () => {
  link.full = () => false
  await migrate()
  await addPeople([{ id: 'usr_boss', email: 'boss@example.com', role: 'owner' }, { id: 'usr_mem', email: 'mem@example.com', role: 'member' }])
  await db.insertInto('agent').values({ owner_id: 'usr_boss', instructions: '#', model: 'claude:sonnet', channel_key: seal('k'), id: 'ag_movr0001', name: 'Mover', net: 81, shared: true }).execute()
  Object.assign(config, { runtimeImage: IMAGE })
  answerErrors(app)
  enforceSecurity(app)
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)
  await app.register(websocket, { options: { maxPayload: 1 << 20 } })
  await app.register(connectController, { prefix: '/connect' })
  origin = await app.listen({ port: 0, host: '127.0.0.1' })
})

after(async () => {
  runtime?.kill('SIGKILL')
  await app.close()
  for (const dir of [data, away]) rmSync(dir, { recursive: true, force: true })
})

test('both packages agree on where a bot lives', () => assert.equal(BOT_HOME, SHARED_HOME))

test('a computer joins with a one-use code from an admin, once OpenHut has an address', async () => {
  assert.throws(() => computers.command({ actor: boss }), { status: 409 })
  await settings.setAddress(origin)
  assert.throws(() => computers.command({ actor: member }), { status: 403 })
  const { command } = computers.command({ actor: boss })
  assert.match(command, new RegExp(`^curl -fsSL ${origin}/connect \\| sudo sh -s -- ohc_`))
  const script = await (await fetch(`${origin}/connect`)).text()
  assert.ok(script.includes(`SERVER='${origin}'`) && script.includes('ghcr.io/example/runtime') && !/@[A-Z]+@/.test(script))
  assert.equal(await (await fetch(`${origin}/connect/version`)).text(), IMAGE)

  assert.equal((await joined({ code: `ohc_${'x'.repeat(32)}` })).status, 410)
  const { key } = await (await joined({ code: codeIn(command) })).json() as { key: string }
  assert.equal((await joined({ code: codeIn(command) })).status, 410, 'a code works once')
  writeFileSync(join(away, 'key'), key)
  assert.equal(await stateOf(), 'offline')
  start()
  await until(async () => await stateOf() === 'connected')
  await until(() => readdirSync(away).includes('ready'))
  await orgScope.run('org_other', async () => assert.deepEqual(await computers.list(), []))
})

test('a bot moves there, works there, and its large files cross in pieces', async () => {
  const [{ id }] = await computers.list()
  await assert.rejects(botService.update({ actor: member, id: 'ag_movr0001', patch: { computerId: id } }), { status: 403 })
  await assert.rejects(botService.update({ actor: boss, id: 'ag_movr0001', patch: { computerId: 'cmp_gone' } }), { status: 404 })
  const moved = await botService.update({ actor: boss, id: 'ag_movr0001', patch: { computerId: id } })
  assert.deepEqual(moved.computer, { id, name: 'studio' })
  await until(() => readdirSync(join(away, 'agent-conf')).includes('ag_movr0001'))
  assert.equal(gatewayOf({ net: 81, computer_id: id }), `${origin}/gateway`)
  assert.match(gatewayOf({ net: 81, computer_id: null }), /^http:\/\/10\.200\.81\.1:/)

  const big = Buffer.alloc(3 << 20, 'openhut ')
  const { path } = await agentd.write({ id: 'ag_movr0001', path: 'home/uploads/big.txt', body: big })
  assert.ok(big.equals((await agentd.read({ id: 'ag_movr0001', path }))!))
  await assert.rejects(portOf({ botId: 'ag_movr0001', net: 81, port: 3000 }), { status: 409 })
  forgetStates()
  assert.equal((await containerStates())!.ag_movr0001, 'running')
})

test('another key can’t answer a call, and an unknown one is refused', async () => {
  const closed = (path: string, key: string) => new Promise<number>((resolve) => new WebSocket(`${origin.replace('http', 'ws')}${path}`, { headers: { authorization: `Bearer ${key}` } }).once('close', resolve))
  const other = `ohk_${'z'.repeat(32)}`
  assert.equal(await closed('/connect/link', other), 4001)
  assert.equal(await closed(`/connect/calls/call_${'z'.repeat(24)}`, other), 4001)
  const { key } = await (await joined({ code: codeIn(computers.command({ actor: boss }).command), name: 'second' })).json() as { key: string }
  assert.equal(await closed(`/connect/calls/call_${'z'.repeat(24)}`, key), 1005)
  const second = (await computers.list()).find((each) => each.name === 'second')!
  await computers.remove({ actor: boss, id: second.id })
  assert.equal(await closed('/connect/link', key), 4001)
})

test('a running call finishes before an update, and the computer comes back', async () => {
  const [{ id }] = await computers.list()
  runtime!.kill('SIGTERM')
  await until(async () => await stateOf() === 'updating')
  await assert.rejects(agentd.stat({ id: 'ag_movr0001', paths: [] }), /updating/)
  await assert.rejects(computers.requireUp(id), { status: 409 })
  await until(() => runtime!.exitCode !== null)
  start()
  await until(async () => await stateOf() === 'connected')
  assert.ok(await agentd.read({ id: 'ag_movr0001', path: 'home/uploads/big.txt' }))
})

test('a bot that moves off a computer leaves no working token there', async () => {
  const [{ id }] = await computers.list()
  const { token_epoch: epoch } = await db.selectFrom('agent').select('token_epoch').where('id', '=', 'ag_movr0001').executeTakeFirstOrThrow()
  await botService.update({ actor: boss, id: 'ag_movr0001', patch: { computerId: null } })
  assert.equal(await botService.byToken({ token: gatewayToken({ id: 'ag_movr0001', epoch }) }), undefined)
  await botService.update({ actor: boss, id: 'ag_movr0001', patch: { computerId: id } })
})

test('removing a computer sends its bots home and shuts it out', async () => {
  const [{ id }] = await computers.list()
  await assert.rejects(computers.remove({ actor: member, id }), { status: 403 })
  const { token_epoch: epoch } = await db.selectFrom('agent').select('token_epoch').where('id', '=', 'ag_movr0001').executeTakeFirstOrThrow()
  const token = gatewayToken({ id: 'ag_movr0001', epoch })
  assert.ok(await botService.byToken({ token }))
  await computers.remove({ actor: boss, id })
  assert.equal(await botService.byToken({ token }), undefined, 'the token left on that computer stops working')
  assert.deepEqual(await computers.list(), [])
  assert.equal((await db.selectFrom('agent').select('computer_id').where('id', '=', 'ag_movr0001').executeTakeFirstOrThrow()).computer_id, null)
  await until(() => readdirSync(join(data, 'agent-conf')).includes('ag_movr0001'))
})
