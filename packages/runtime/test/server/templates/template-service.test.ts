import { test } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { templateController } from '../../../src/server/templates/template-controller.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { seal, sha } from '../../../src/server/platform/secrets.ts'
import { runSet } from '../../../src/server/agents/run-set.ts'
import { fakeAgentd, refresh, signIn } from '../agents/signed-in.ts'
import { addPeople } from '../people.ts'

fakeAgentd()
await migrate()
await addPeople([
  { id: 'usr_tplown', email: 'own@example.com', role: 'member', removed_at: null },
  { id: 'usr_tplpal', email: 'pal@example.com', role: 'member', removed_at: null },
  { id: 'usr_tpladm', email: 'adm@example.com', role: 'admin', removed_at: null },
])
await db.insertInto('agent').values({ id: 'ag_tplqaqa', name: 'AI QA', owner_id: 'usr_tplown', owner: 'own@example.com', shared: true, instructions: '# AI QA\n\nTests every pull request.', model: 'claude:sonnet', net: 140, channel_key: seal('k'.repeat(48)) }).execute()
await db.insertInto('connection').values([
  { id: 'cn_tplgith', kind: 'github', name: 'GitHub', owner_id: 'usr_tplown', config: seal(JSON.stringify({ token: 'ghp_SECRETTOKEN' })) },
  { id: 'cn_tplpost', kind: 'postgres', name: 'Prod DB', owner_id: 'usr_tplown', config: seal(JSON.stringify({ url: 'postgres://u:SECRETPASS@db/prod' })) },
]).execute()
await db.insertInto('connection_access').values([{ id: 'gr_tplone1', connection_id: 'cn_tplgith', agent_id: 'ag_tplqaqa' }, { id: 'gr_tpltwo2', connection_id: 'cn_tplpost', agent_id: 'ag_tplqaqa' }]).execute()
await db.insertInto('channel').values({ id: 'ch_tplslak', agent_id: 'ag_tplqaqa', kind: 'telegram', status: 'connected', account: '@qa_bot', owner_address: '15550001111', open: false, allowed: '', secrets: seal(JSON.stringify({ botToken: '123:SECRETBOT' })) }).execute()
for (const who of ['own', 'pal', 'adm']) await db.insertInto('session').values({ id: `ses_${`tok-${who}`}`, token_hash: sha(`tok-${who}`), account_id: `acc_${`usr_tpl${who}`}`, expires_at: new Date(Date.now() + 60_000) }).execute()
signIn()
runSet.watch()
await refresh()

const as = (who: string) => ({ cookie: `openhut_session=tok-${who}` })
const app = Fastify()
answerErrors(app)
app.setValidatorCompiler(validatorCompiler)
app.setSerializerCompiler(serializerCompiler)
await app.register(templateController, { prefix: '/api/templates' })
test.after(() => app.close())

test('sharing an agent saves its name, job, instructions and app kinds, never keys or channels, and the whole team lists it', async () => {
  const shared = await app.inject({ method: 'POST', url: '/api/templates', headers: as('own'), payload: { agent: 'ag_tplqaqa', face: '{"body":4}' } })
  assert.equal(shared.statusCode, 200)
  const template = shared.json()
  assert.deepEqual(Object.keys(template).sort(), ['apps', 'canRemove', 'createdAt', 'face', 'id', 'instructions', 'name', 'object', 'sharedBy', 'summary'])
  assert.deepEqual([template.name, template.face, template.sharedBy, template.canRemove], ['AI QA', '{"body":4}', 'own@example.com', true])
  assert.deepEqual(template.apps.sort(), ['github', 'postgres'])
  assert.match(template.instructions, /Tests every pull request/)
  const row = await db.selectFrom('template').selectAll().where('id', '=', template.id).executeTakeFirstOrThrow()
  assert.doesNotMatch(JSON.stringify(row), /SECRET|cn_tpl|ch_tpl|qa_bot/)

  const page = (await app.inject({ method: 'GET', url: '/api/templates', headers: as('pal') })).json<{ object: string; url: string; hasMore: boolean; data: { id: string; canRemove: boolean }[] }>()
  assert.deepEqual([page.object, page.url, page.hasMore], ['list', '/api/templates', false])
  assert.deepEqual(page.data.map((each) => [each.id, each.canRemove]), [[template.id, false]])
})

test('sharing again updates the one template; only who can change the agent shares it', async () => {
  const again = await app.inject({ method: 'POST', url: '/api/templates', headers: as('own'), payload: { agent: 'ag_tplqaqa' } })
  assert.equal(again.statusCode, 200)
  assert.equal((await db.selectFrom('template').select('id').execute()).length, 1)
  const refused = await app.inject({ method: 'POST', url: '/api/templates', headers: as('pal'), payload: { agent: 'ag_tplqaqa' } })
  assert.equal(refused.statusCode, 403)
})

test('a teammate can\'t remove it; the person who shared it or an admin can', async () => {
  const [first] = (await app.inject({ method: 'GET', url: '/api/templates', headers: as('own') })).json().data
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/templates/${first.id}`, headers: as('pal') })).statusCode, 403)
  const gone = await app.inject({ method: 'DELETE', url: `/api/templates/${first.id}`, headers: as('adm') })
  assert.deepEqual(gone.json(), { id: first.id, object: 'template', deleted: true })
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/templates/${first.id}`, headers: as('own') })).statusCode, 404)
  const mine = (await app.inject({ method: 'POST', url: '/api/templates', headers: as('own'), payload: { agent: 'ag_tplqaqa' } })).json()
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/templates/${mine.id}`, headers: as('own') })).statusCode, 200)
  assert.deepEqual((await app.inject({ method: 'GET', url: '/api/templates', headers: as('own') })).json().data, [])
})
