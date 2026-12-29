import { test } from 'node:test'
import assert from 'node:assert/strict'
import { outbox, type Unsent } from '../../../src/features/threads/outbox.ts'

type Said = { id: string }
const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

function box({ online = true, kept = {} }: { online?: boolean; kept?: Record<string, string> } = {}) {
  const storage = Object.defineProperties(kept, {
    getItem: { value: (key: string) => kept[key] ?? null },
    setItem: { value: (key: string, value: string) => { kept[key] = value } },
    removeItem: { value: (key: string) => { delete kept[key] } },
  }) as unknown as Storage
  const net = { online, fail: '', posted: [] as Unsent<Said>[], hold: false }
  const made = outbox<Said>({
    storage, prefix: 'unsent.', online: () => net.online,
    post: (row) => {
      net.posted.push(row)
      if (net.hold) return new Promise(() => undefined)
      return net.fail ? Promise.reject(new Error(net.fail)) : Promise.resolve()
    },
  })
  return { ...made, net, kept, ids: () => net.posted.map((row) => row.message.id) }
}

test('a message written offline survives a reload and goes out in order once you are back', async () => {
  const before = box({ online: false })
  before.send({ thread: 'ops', message: { id: 'q1' }, typedAfter: 'msg_1' })
  before.send({ thread: 'ops', message: { id: 'q2' } })
  await tick()
  assert.deepEqual(before.ids(), [])
  assert.deepEqual(before.read().map((row) => [row.state, row.problem]), [['waiting', undefined], ['waiting', undefined]])
  const after = box({ kept: { ...before.kept } })
  after.again()
  await tick()
  assert.deepEqual(after.ids(), ['q1', 'q2'])
  assert.equal(after.net.posted[0]!.typedAfter, undefined)
  assert.deepEqual(after.read(), [])
  assert.deepEqual(Object.keys(after.kept), [])
})

test('trying again sends the same message, and a failure never drops it', async () => {
  const { send, again, read, net, ids, kept } = box()
  net.fail = 'Can’t reach OpenHut.'
  send({ thread: 'ops', message: { id: 'q1' }, typedAfter: 'msg_1' })
  await tick()
  assert.deepEqual(read().map((row) => [row.message.id, row.state, row.problem]), [['q1', 'waiting', 'Can’t reach OpenHut.']])
  again('q1')
  await tick()
  assert.equal(Object.keys(kept).length, 1)
  net.fail = ''
  again('q1')
  await tick()
  assert.deepEqual(ids(), ['q1', 'q1', 'q1'])
  assert.deepEqual(net.posted.map((row) => row.typedAfter), ['msg_1', undefined, undefined])
  assert.deepEqual(read(), [])
})

test('the next message goes as soon as the first one shows in the chat', async () => {
  const { send, forget, net, ids } = box()
  net.hold = true
  send({ thread: 'ops', message: { id: 'q1' } })
  send({ thread: 'ops', message: { id: 'q2' } })
  send({ thread: 'sales', message: { id: 'q3' } })
  await tick()
  assert.deepEqual(ids(), ['q1', 'q3'])
  forget(['q1'])
  await tick()
  assert.deepEqual(ids(), ['q1', 'q3', 'q2'])
})

test('one unreadable message never hides the others that wait', () => {
  const kept = { 'unsent.q1': '{broken', 'unsent.q2': JSON.stringify({ thread: 'ops', message: { id: 'q2' }, state: 'sending' }) }
  assert.deepEqual(box({ online: false, kept }).read().map((row) => [row.message.id, row.state]), [['q2', 'waiting']])
})
