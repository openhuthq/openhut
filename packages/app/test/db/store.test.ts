import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { notifyManager } from '@tanstack/react-query'
import { client } from '../../src/db/client.ts'
import { defineStore } from '../../src/db/store.ts'

type Row = { id: string; title: string; archived: boolean; pinned?: boolean }
const server = new Map<string, Row>()
const calls: { go: () => void; fail: () => void }[] = []
const tick = () => new Promise((resolve) => setTimeout(resolve, 5))
const reply = <T>(value: () => T) => new Promise<T>((resolve, reject) => calls.push({ go: () => resolve(value()), fail: () => reject(new Error('offline')) }))
const missing = () => Object.assign(new Error('gone'), { status: 404 })
const threads = defineStore<Row>({
  name: 'threads',
  part: (row) => row.archived ? 'archived' : 'open',
  order: (a, b) => a.id.localeCompare(b.id),
  load: async (at) => [...server.values()].filter((row) => (row.archived ? 'archived' : 'open') === at),
  one: async (id) => {
    const row = server.get(id)
    if (!row) throw missing()
    return row
  },
})
const save = (id: string, patch: Partial<Row> | null) => threads.change({
  input: { id, patch },
  to: (input) => input,
  send: () => reply(() => {
    if (!patch) { server.delete(id); return null }
    const row = { ...server.get(id), ...patch } as Row
    server.set(id, row)
    return row
  }),
})
const titles = (at = 'open') => threads.read(at)?.map((row) => row.title)

beforeEach(async () => {
  client.clear()
  server.clear()
  calls.length = 0
  for (const id of ['a', 'b']) server.set(id, { id, title: id, archived: false })
  await Promise.all([threads.load('open'), threads.load('archived')])
})

test('a change shows at once and never flickers back', async () => {
  const seen: string[] = []
  const look = () => seen.push(titles()![0])
  const off = [client.getQueryCache().subscribe(notifyManager.batchCalls(look)), client.getMutationCache().subscribe(notifyManager.batchCalls(look))]
  const done = save('a', { title: 'new' })
  assert.deepEqual(titles(), ['new', 'b'])
  await tick()
  calls[0].go()
  await done
  await tick()
  for (const stop of off) stop()
  assert.ok(seen.length > 1)
  assert.ok(seen.every((title) => title === 'new'), seen.join())
})

test('two edits to one row save in order, and a failed one undoes only itself', async () => {
  const first = save('a', { title: 'one' })
  const second = save('a', { pinned: true })
  await tick()
  assert.equal(calls.length, 1)
  calls[0].fail()
  await assert.rejects(first, /offline/)
  await tick()
  assert.deepEqual(threads.read('open')![0], { id: 'a', title: 'a', archived: false, pinned: true })
  calls[1].go()
  await second
  assert.equal(threads.read('open')![0].pinned, true)
})

test('archiving moves the row between lists at once', async () => {
  const done = save('a', { archived: true })
  assert.deepEqual([titles(), titles('archived')], [['b'], ['a']])
  await tick()
  calls[0].go()
  await done
  assert.deepEqual([titles(), titles('archived')], [['b'], ['a']])
})

test('a list that lands mid-save cannot bring the old value back', async () => {
  const done = save('a', { title: 'new' })
  await threads.again()
  await threads.load('open')
  assert.equal(titles()![0], 'new')
  await tick()
  calls[0].go()
  await done
  assert.equal(titles()![0], 'new')
})

test('add and remove, kept in order', async () => {
  const add = save('0', { id: '0', title: 'first', archived: false })
  assert.deepEqual(titles(), ['first', 'a', 'b'])
  await tick()
  calls[0].go()
  await add
  const drop = save('b', null)
  assert.deepEqual(titles(), ['first', 'a'])
  await tick()
  calls[1].go()
  await drop
  assert.deepEqual(titles(), ['first', 'a'])
})

test('a live event reads a known row again, drops a deleted one and reloads the list for a new one', async () => {
  server.set('a', { id: 'a', title: 'from someone else', archived: true })
  await threads.refresh('a')
  assert.deepEqual([titles(), titles('archived')], [['b'], ['from someone else']])
  server.delete('b')
  await threads.refresh('b')
  assert.deepEqual(titles(), [])
  server.set('c', { id: 'c', title: 'c', archived: false })
  await threads.refresh('c')
  await threads.load('open')
  assert.deepEqual(titles(), ['c'])
})

test('a slow live answer cannot overwrite a newer one', async () => {
  const slow: ((row: Row) => void)[] = []
  const rows = defineStore<Row>({ name: 'slow', load: async () => [{ id: 'a', title: 'start', archived: false }], one: () => new Promise((resolve) => slow.push(resolve)) })
  await rows.load()
  const old = rows.refresh('a')
  const fresh = rows.refresh('a')
  slow[1]({ id: 'a', title: 'newest', archived: false })
  await fresh
  slow[0]({ id: 'a', title: 'older', archived: false })
  await old
  assert.equal(rows.read()![0].title, 'newest')
})

test('one row can be in two lists, and leaves the one it no longer belongs to', async () => {
  type Ask = { id: string; agentId: string; yours?: boolean }
  const asks = defineStore<Ask>({ name: 'asks', part: (ask) => [ask.agentId, ...ask.yours ? ['inbox'] : []], load: async () => [{ id: 'q', agentId: 'bot', yours: true }] })
  await Promise.all([asks.load('bot'), asks.load('inbox')])
  await asks.put({ id: 'q', agentId: 'bot' })
  assert.deepEqual([asks.read('bot')?.length, asks.read('inbox')?.length], [1, 0])
})

test('a new row shows once, and a list not loaded yet stays unloaded', async () => {
  client.removeQueries({ queryKey: ['threads', 'archived'] })
  const row = { id: 'n', title: 'new', archived: false }
  await threads.put(row)
  await threads.put(row)
  await threads.put({ id: 'x', title: 'x', archived: true })
  assert.deepEqual(titles(), ['a', 'b', 'new'])
  assert.equal(titles('archived'), undefined)
})

test('a switch can change part of a row from what the row holds now', async () => {
  const pending = threads.change({ input: 'a', to: (id) => ({ id, patch: (row) => ({ title: `${row.title}!` }) }), send: () => reply(() => ({ id: 'a', title: 'a!', archived: false })) })
  assert.deepEqual(titles(), ['a!', 'b'])
  await tick()
  calls[0].go()
  await pending
  assert.deepEqual(titles(), ['a!', 'b'])
})

test('reopening a chat reuses a recent list but invalidation still fetches fresh data', async () => {
  let reads = 0
  const roster = defineStore<Row>({ name: 'bots', load: async () => [{ id: 'a', title: String(++reads), archived: false }] })
  await roster.load()
  await roster.load()
  assert.equal(reads, 1)
  await roster.again()
  await roster.load()
  assert.equal(roster.read()?.[0]?.title, '2')
})
