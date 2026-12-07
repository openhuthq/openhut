import { test } from 'node:test'
import assert from 'node:assert/strict'
import { throughWake, waking, wakingAgents, WAKING_HEADER } from '../../src/lib/waking.ts'

const asleep = (state: 'waking' | 'failed') => new Response(JSON.stringify({ error: { message: 'Waking up.' }, waking: { state, agents: [{ id: 'ag_eggchief', name: 'Chief of Staff', profile: 'egghead' }] } }), { status: 503, headers: { [WAKING_HEADER]: state, 'retry-after': '0.01' } })

test('a request sent while the computer wakes is sent again until it gets through', async () => {
  const answers = [asleep('waking'), asleep('waking'), new Response('{}', { status: 200 })]
  let sent = 0
  const seen: (string | undefined)[] = []
  const response = await throughWake({ send: async () => { seen.push(waking()?.state); return answers[sent++]! } })
  assert.equal(response.status, 200)
  assert.equal(sent, 3)
  assert.deepEqual(seen, [undefined, 'waking', 'waking'])
  assert.equal(waking(), null)
})

test('a computer that failed to start answers at once, and other 503s pass through', async () => {
  assert.equal((await throughWake({ send: async () => asleep('failed') })).status, 503)
  assert.equal(waking()?.state, 'failed')
  assert.equal((await throughWake({ send: async () => new Response('', { status: 503 }) })).status, 503)
  assert.equal(waking(), null)
})

test('a stopped send stops waiting', async () => {
  const stop = new AbortController()
  const sent = throughWake({ send: async () => { stop.abort(new Error('Stopped.')); return asleep('waking') }, signal: stop.signal })
  await assert.rejects(sent, /Stopped/)
})

test('the agents shown while waking are the ones last seen, else the ones Cloud knows, all waking up', () => {
  const [egghead] = wakingAgents({ cloud: { state: 'waking', agents: [{ id: 'ag_eggchief', name: 'Chief of Staff', profile: 'egghead' }] }, base: '/acme' })
  assert.equal(egghead?.name, 'Chief of Staff')
  assert.equal(egghead?.health, 'starting')
  assert.ok(egghead?.face)
})
