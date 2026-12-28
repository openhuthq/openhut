import { test } from 'node:test'
import assert from 'node:assert/strict'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { botService } from '../../../src/server/bots/bot-service.ts'
import Fastify from 'fastify'
import { validatorCompiler } from 'fastify-type-provider-zod'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { sha } from '../../../src/server/platform/secrets.ts'
import { permissionController } from '../../../src/server/permissions/permission-controller.ts'
import { asks } from '../../../src/core/asks.ts'
import { secretService } from '../../../src/server/bots/secret-service.ts'
import { fakeAgentd, refresh, signIn } from './signed-in.ts'
import { addPeople } from '../people.ts'
import { fakeLoop } from '../../helpers/fake-loop.ts'

fakeAgentd()
await migrate()
const person = (id: string, role: 'owner' | 'admin' | 'member') => ({ id, email: `${id}@example.com`, role, removed_at: null })
const owner = person('usr_accowner', 'member')
const picked = person('usr_accpickd', 'member')
const other = person('usr_accother', 'member')
const admin = person('usr_accadmin', 'admin')
await addPeople([person('usr_acctmown', 'owner'), owner, picked, other, admin])
await db.insertInto('agent').values({ id: 'ag_accesst1', name: 'Pepper', owner_id: owner.id, instructions: '# Pepper', model: 'claude:sonnet', net: 9, channel_key: seal('k'.repeat(32)) }).execute()
signIn({ email: owner.email })
await refresh()

const ID = 'ag_accesst1'
const canOpen = async (actor: typeof owner) => (await botService.list({ actor })).some((bot) => bot.id === ID)
const canChat = (actor: typeof owner) => botService.requireUse({ actor, id: ID }).then(() => true, () => false)

test('specific people: the owner, the people picked and admins can list, open and chat; nobody else', async () => {
  await botService.update({ actor: owner, id: ID, patch: { shared: false, people: [picked.email] } })
  for (const [actor, allowed] of [[owner, true], [picked, true], [admin, true], [other, false]] as const) {
    assert.equal(await canOpen(actor), allowed, actor.email)
    assert.equal(await canChat(actor), allowed, actor.email)
    assert.equal((await botService.visibleIds({ actor })).has(ID), allowed, actor.email)
    if (allowed) assert.equal((await botService.get({ actor, id: ID })).id, ID)
    else await assert.rejects(botService.get({ actor, id: ID }), { status: 404 })
  }
})

test('whole team: every member can open and chat', async () => {
  await botService.update({ actor: owner, id: ID, patch: { shared: true } })
  assert.equal(await canOpen(other), true)
  assert.equal(await canChat(other), true)
  await botService.update({ actor: owner, id: ID, patch: { shared: false, people: [] } })
  assert.equal(await canOpen(other), false)
  assert.equal(await canChat(picked), false)
})

test('only the owner changes who has access, and only to people on the team', async () => {
  await assert.rejects(botService.update({ actor: picked, id: ID, patch: { people: [other.email] } }), { status: 403 })
  await assert.rejects(botService.update({ actor: owner, id: ID, patch: { people: ['stranger@example.com'] } }), { status: 400 })
})

test('a picked member can chat, but only the owner or an admin changes its tools, keys and token, or answers its requests', async (t) => {
  const chat = fakeLoop(() => Promise.reject(new Error('Model unavailable.')))
  t.after(() => chat.mock.restore())
  await botService.update({ actor: owner, id: ID, patch: { shared: false, people: [picked.email] } })
  assert.equal(await canChat(picked), true)
  const app = Fastify()
  answerErrors(app)
  app.setValidatorCompiler(validatorCompiler)
  await app.register(permissionController, { prefix: '/api/tool-rules' })
  await db.insertInto('session').values({ id: `ses_${'ohs_pickedsession'}`, token_hash: sha('ohs_pickedsession'), account_id: `acc_${picked.id}`, expires_at: new Date(Date.now() + 60_000) }).execute()
  const cookie = 'openhut_session=ohs_pickedsession'
  const patch = await app.inject({ method: 'PATCH', url: '/api/tool-rules', headers: { cookie }, payload: { agentId: ID, connectionId: 'cn_anything', tools: ['git_credentials'], permission: 'allow' } })
  assert.equal(patch.statusCode, 403)
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/tool-rules?agentId=${ID}&connectionId=cn_anything`, headers: { cookie } })).statusCode, 403)
  await app.close()
  const origin = JSON.stringify({ platform: 'slack', chat_id: 'c1' })
  await db.insertInto('ask').values({ id: 'chg_accesst1', agent_id: ID, kind: 'update_self', input: JSON.stringify({ name: 'Salt' }), title: 'Rename to Salt', why: 'x', origin, expires_at: new Date(Date.now() + 60_000) }).execute()
  await assert.rejects(asks.approve({ actor: picked, id: 'chg_accesst1' }), { status: 403 })
  await assert.rejects(asks.decline({ actor: picked, id: 'chg_accesst1' }), { status: 403 })
  assert.equal((await asks.decline({ actor: owner, id: 'chg_accesst1' })).status, 'declined')
  assert.ok(chat.mock.callCount() > 0)
  await secretService.save({ botId: ID, input: { name: 'STRIPE_KEY', hosts: ['api.stripe.com'], placement: 'header', header: 'Authorization: Bearer {value}' }, value: 'sk_test_x' })
  const [key] = await secretService.list({ actor: picked, botId: ID })
  await assert.rejects(secretService.replace({ actor: picked, id: key.id, value: 'sk_test_y' }), { status: 403 })
  await assert.rejects(secretService.delete({ actor: picked, id: key.id }), { status: 403 })
  await assert.rejects(botService.revokeToken({ actor: picked, id: ID }), { status: 403 })
  assert.equal((await secretService.delete({ actor: owner, id: key.id })).deleted, true)
  assert.equal((await botService.revokeToken({ actor: owner, id: ID })).id, ID)
})

test('an admin edits any bot, someone else\'s too; a member only their own', async () => {
  await botService.update({ actor: admin, id: ID, patch: { instructions: '# Pepper\n\nAnswers billing questions.' } })
  await botService.update({ actor: admin, id: ID, patch: { codeExecution: false, shared: true } })
  const edited = await botService.get({ actor: admin, id: ID })
  assert.deepEqual([edited.summary, edited.codeExecution, edited.canEdit, edited.canManage], ['', false, true, true])
  assert.equal((await botService.revokeToken({ actor: admin, id: ID })).id, ID)
  await assert.rejects(botService.update({ actor: other, id: ID, patch: { instructions: '# Pepper' } }), { status: 403 })
  await assert.rejects(botService.update({ actor: other, id: ID, patch: { codeExecution: true } }), { status: 403 })
  const seen = await botService.get({ actor: other, id: ID })
  assert.deepEqual([seen.canEdit, seen.canManage], [false, false])
})

test('a bot lists when its newest message in any of its threads was sent', async () => {
  await db.insertInto('thread').values({ id: 'th_accactv1', agent_id: ID, title: 'Side work', origin: JSON.stringify({ platform: 'app', chat_id: 'th_accactv1' }) }).execute()
  await db.insertInto('message').values({ id: 'msg_accactv1', thread_id: 'th_accactv1', body: '{}', created_at: new Date('2030-01-02T10:00:00Z') }).execute()
  assert.equal((await botService.list({ actor: owner })).find((bot) => bot.id === ID)?.activeAt, '2030-01-02T10:00:00.000Z')
})
