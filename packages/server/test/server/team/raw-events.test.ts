import { addPeople } from '../people.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { config } from '../../../src/server/platform/config.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { emit } from '../../../src/server/platform/events.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { track } from '../../../src/server/platform/track.ts'
import { rawEvents } from '../../../src/server/team/raw-events.ts'

await migrate()
await db.deleteFrom('setting').where('name', '=', 'model_seen').execute()
await settings.reload()

type Sent = { instance: string; version: string; kind: string; label?: string; teamName?: string; country?: string; events: { id: string; name: string; properties: Record<string, unknown>; at: number }[] }

const until = async (done: () => boolean | Promise<boolean>) => {
  for (let tries = 0; tries < 200 && !await done(); tries++) await new Promise((resolve) => setTimeout(resolve, 10))
  assert.ok(await done())
}

const finished = (id: string, botId = 'ag_one') => emit({ name: 'run.finished', target: { type: 'run', id, agentId: botId }, properties: { asked_by: 'schedule', outcome: 'done', ms: 1200, tokens: 42, prompt: 'private' } })

test('a server sends raw events only after Share, once each, and a failed send goes with the next', async (t) => {
  const posts: Sent[] = []
  let status = 202
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    posts.push(JSON.parse(String(init.body)) as Sent)
    return new Response(null, { status })
  })
  Object.assign(config, { eventsUrl: 'https://events.invalid' })
  t.after(() => { Object.assign(config, { eventsUrl: '' }) })
  await db.insertInto('setting').values({ name: 'usage_data', value: 'on' }).execute()
  await settings.reload()
  await settings.setModelSeen()
  await rawEvents.start()
  finished('msg_before')
  emit({ name: 'person.joined', target: { type: 'person', id: 'usr_a', role: 'member' } })
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(posts.length, 0)
  assert.deepEqual(await db.selectFrom('event').select('id').execute(), [])

  await settings.setSharing(true)
  status = 503
  finished('msg_one')
  await until(() => posts.length === 1)
  finished('msg_one')
  status = 202
  emit({ name: 'person.joined', target: { type: 'person', id: 'usr_owner', role: 'owner' } })
  emit({ name: 'person.joined', target: { type: 'person', id: 'usr_b', role: 'member' } })
  await until(async () => (await db.selectFrom('event').select('id').where('sent_at', 'is not', null).execute()).length === 2)
  const { instance, version, kind, country, events } = posts.at(-1)!
  assert.match(instance, /^[0-9a-f-]{36}$/)
  assert.deepEqual([version, kind, country], [config.build, 'server', undefined])
  assert.deepEqual(events.map(({ name, properties }) => ({ name, properties })), [
    { name: 'run_finished', properties: { asked_by: 'schedule', outcome: 'done', ms: 1200, tokens: 42 } },
    { name: 'member_joined', properties: {} },
  ])
  assert.equal(events[0].id, posts[0].events[0].id)

  emit({ name: 'provider.connected', target: { type: 'provider', id: 'openai' } })
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal((await db.selectFrom('event').select('id').where('name', '=', 'model_connected').execute()).length, 0)
  const calls = posts.length
  await settings.setSharing(false)
  finished('msg_after')
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(posts.length, calls)
})

test('setup sends each pick and failure, the first model and only the first message', async () => {
  await settings.setSharing(true)
  await db.deleteFrom('event').execute()
  await db.deleteFrom('setting').where('name', 'in', ['model_seen', 'message_seen']).execute()
  await settings.reload()
  emit({ name: 'provider.attempted', properties: { model: 'claude', reason: undefined } })
  emit({ name: 'provider.attempted', properties: { model: 'claude', reason: 'refused' } })
  emit({ name: 'admin.updated', target: { type: 'admin', id: 'install', fields: ['seatToken'] } })
  emit({ name: 'person.asked', properties: { wording: 'suggestion', text: 'private' } })
  await until(async () => settings.messageSeen() && (await db.selectFrom('event').select('id').execute()).length === 4)
  emit({ name: 'person.asked', properties: { wording: 'own' } })
  await new Promise((resolve) => setTimeout(resolve, 50))
  const sent = await db.selectFrom('event').select(['name', 'properties']).orderBy('name').execute()
  assert.deepEqual(sent.map(({ name, properties }) => [name, properties]), [
    ['first_message_sent', { wording: 'suggestion' }],
    ['model_connected', { model: 'claude' }],
    ['model_failed', { model: 'claude', reason: 'refused' }],
    ['model_picked', { model: 'claude' }],
  ])
})

test('turning sharing off forgets what was waiting to be sent', async () => {
  await settings.setSharing(true)
  await track.event({ name: 'member_joined' })
  assert.ok((await db.selectFrom('event').select('id').where('sent_at', 'is', null).execute()).length)
  await track.forget()
  assert.equal((await db.selectFrom('event').select('id').where('sent_at', 'is', null).execute()).length, 0)
})

test('self-hosted events include just the configured hostname after a separate opt-in', async (t) => {
  const posts: Sent[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    posts.push(JSON.parse(String(init.body)) as Sent)
    return new Response(null, { status: 202 })
  })
  const before = config.eventsUrl
  config.eventsUrl = 'https://events.invalid'
  t.after(() => { config.eventsUrl = before })
  const send = async () => {
    await track.event({ name: 'member_joined' })
    await track.flush()
    return posts.at(-1)?.label
  }
  await settings.setSharing(true)
  await settings.setAddress('https://hut.example.com:8443')
  assert.equal(await send(), undefined)
  await settings.setSharedHostname('hut.example.com')
  assert.equal(await send(), 'hut.example.com')
  await settings.setAddress('https://other.example.com')
  assert.equal(await send(), undefined)
  await settings.setSharing(false)
  await settings.setAddress('https://hut.example.com')
  await settings.setSharing(true)
  assert.equal(await send(), undefined)
  assert.equal(posts.length, 4)
})

test('unnamed installs identify once per build, retry failed sends and never send private hostnames', async (t) => {
  const posts: Sent[] = []
  const before = { eventsUrl: config.eventsUrl, build: config.build }
  t.after(() => { Object.assign(config, before) })
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    posts.push(JSON.parse(String(init.body)) as Sent)
    return new Response(null, { status: posts.length === 1 ? 503 : 202 })
  })
  Object.assign(config, { eventsUrl: 'https://events.invalid', build: '0.6.1' })
  const start = async () => {
    await track.identify({ startup: true })
    await track.flush()
  }
  await settings.setSharing(false)
  await settings.setAddress('https://private.example.com')
  await start()
  assert.equal(posts.length, 0)
  await settings.setSharing(true)
  await start()
  await start()
  await start()
  assert.equal(posts.length, 2)
  assert.equal(posts[0].events[0].id, posts[1].events[0].id)
  assert.deepEqual(posts[1].events.map(event => event.name), ['server_identified'])
  assert.deepEqual(posts[1].events[0].properties, { agents: 0 })
  assert.equal(posts[1].teamName, undefined)
  assert.doesNotMatch(JSON.stringify(posts), /private.example.com/)
  Object.assign(config, { build: '0.6.2' })
  await settings.setTeamName('North Star')
  await start()
  assert.equal(posts[2].instance, posts[0].instance)
  assert.equal(posts[2].teamName, 'North Star')
  assert.notEqual(posts[2].events[0].id, posts[1].events[0].id)
})

test('agent changes send only the current count when sharing is on', async (t) => {
  const posts: Sent[] = []
  const before = config.eventsUrl
  t.after(() => { config.eventsUrl = before })
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    posts.push(JSON.parse(String(init.body)) as Sent)
    return new Response(null, { status: 202 })
  })
  config.eventsUrl = 'https://events.invalid'
  await settings.setSharing(true)
  await addPeople({ id: 'usr_countbot', email: 'owner@example.com', role: 'owner' })
  const target = { type: 'agent', id: 'ag_private1', name: 'Private bot' }
  await db.insertInto('agent').values({ id: target.id, name: target.name, owner_id: 'usr_countbot', instructions: '', model: 'sonnet', net: 48, channel_key: 'test' }).execute()
  emit({ name: 'agent.created', target })
  await until(() => posts.length === 1)
  await db.deleteFrom('agent').where('id', '=', target.id).execute()
  emit({ name: 'agent.deleted', target })
  await until(() => posts.length === 2)
  await track.flush()
  assert.deepEqual(posts.flatMap(post => post.events.map(({ name, properties }) => [name, properties])), [
    ['server_identified', { agents: 1 }], ['server_identified', { agents: 0 }],
  ])
  assert.doesNotMatch(JSON.stringify(posts), /ag_private1|Private bot|usr_countbot/)
  await settings.setSharing(false)
  await track.identify()
  await track.flush()
  assert.equal(posts.length, 2)
})
