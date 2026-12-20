import { test } from 'node:test'
import assert from 'node:assert/strict'
import { QueryClient } from '@tanstack/react-query'
import type { SourcedThread } from '../../../src/lib/places.ts'
import { INBOX_KEY, asksKey, THREADS_KEY, listedThreadsKey, threadKey } from '../../../src/lib/query-keys.ts'
import { commitSettlement, PROBLEMS, recoveryKey } from '../../../src/features/threads/settlement-cache.ts'
import { EMPTY, type Failure, type Recovery } from '../../../src/features/threads/settle.ts'

const row = (id: string, archived = false) => ({ id, agentId: 'owner', title: id, archived } as SourcedThread)
const offline = async (): Promise<SourcedThread> => { throw Error('offline') }
const pill = 'tracked:parent'
const list = 'list:owner'
function fixture() {
  const client = new QueryClient()
  const open = listedThreadsKey({ mine: false, archived: false })
  const archived = listedThreadsKey({ mine: false, archived: true })
  for (const key of [open, THREADS_KEY]) client.setQueryData(key, [row('a'), row('b')])
  client.setQueryData(archived, [])
  client.setQueryData(threadKey('a'), row('a'))
  const state = (scope: string) => client.getQueryData<Recovery>(recoveryKey(scope)) ?? EMPTY
  const failures = () => client.getQueryData<Failure[]>(PROBLEMS) ?? []
  const check = (settled: boolean) => {
    assert.equal(client.getQueryData<SourcedThread>(threadKey('a'))?.archived, settled)
    for (const key of [open, archived]) assert.equal(client.getQueryData<SourcedThread[]>(key)?.some(item => item.id === 'a'), key === archived ? settled : !settled)
  }
  return { client, state, failures, check }
}

test('a late read cannot overwrite a newer write, detail, lists or undo', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const { client, state, failures, check } = fixture()
  const threads = [row('a')]
  const late = Promise.withResolvers<SourcedThread>()
  const checking = commitSettlement(client, pill, { threads, checkOnly: true }, { read: () => late.promise, write: offline })
  await commitSettlement(client, list, { threads }, { read: offline, write: async () => row('a', true) })
  late.resolve(row('a'))
  assert.deepEqual((await checking).failed, [])
  check(true)
  assert.deepEqual(failures(), [])
  assert.equal(state(list).recent[0].id, 'a')
})

test('inverse from another chat supersedes one member of a slow batch through publication', async () => {
  const { client, state, failures, check } = fixture()
  const late = Promise.withResolvers<SourcedThread>()
  const batch = commitSettlement(client, list, { threads: [row('a'), row('b')], bulk: true }, {
    read: offline, write: async item => item.id === 'a' ? row('a', true) : late.promise,
  })
  await new Promise(resolve => setImmediate(resolve))
  await commitSettlement(client, 'chat:a', { threads: [row('a', true)], settled: false }, { read: offline, write: async () => row('a') })
  late.resolve(row('b', true))
  assert.deepEqual((await batch).confirmed.map(item => item.id), ['b'])
  assert.deepEqual(state(list).batch.map(item => item.id), ['b'])
  check(false)
  assert.deepEqual(failures(), [])
})

test('unknowns block conflicting writes across scopes until fresh server evidence, stale checks lose', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const { client, failures, check, state } = fixture()
  const threads = [row('a')]
  let calls = 0
  const io = { read: offline, write: async () => { calls++; return row('a', true) } }
  await commitSettlement(client, pill, { threads }, { read: offline, write: offline })
  const retry = failures()[0].operation
  assert.ok(failures()[0].unknown)
  await commitSettlement(client, list, { threads }, io)
  assert.equal(calls, 0)
  const late = Promise.withResolvers<SourcedThread>()
  const old = commitSettlement(client, pill, { threads, retry, checkOnly: true }, { read: () => late.promise, write: offline })
  await client.fetchQuery({ queryKey: threadKey('a'), queryFn: async () => row('a') })
  assert.equal(failures()[0].unknown, false)
  await commitSettlement(client, list, { threads, retry }, io)
  late.resolve(row('a'))
  await old
  check(true)
  assert.equal(state(list).recent.length, 1)
  await commitSettlement(client, 'chat:a', { threads, settled: false }, { read: offline, write: offline })
  assert.ok(failures()[0].unknown)
  await client.fetchQuery({ queryKey: threadKey('a'), queryFn: async () => row('a') })
  assert.deepEqual(failures(), [])
  assert.deepEqual(state(list).recent, [])
  check(false)
})

test('absolute undo windows prune separately while failures survive unmounted scopes', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const { client, state, failures } = fixture()
  const save = (id: string) => commitSettlement(client, list, { threads: [row(id)] }, { read: offline, write: async () => row(id, true) })
  await save('a')
  t.mock.timers.tick(1500)
  await save('b')
  await commitSettlement(client, list, { threads: [row('c')] }, { read: offline, write: offline })
  assert.deepEqual(state(list).recent.map(item => item.expires), [4000, 2500])
  t.mock.timers.tick(1000)
  assert.deepEqual(state(list).recent.map(item => item.id), ['b'])
  t.mock.timers.tick(1500)
  assert.deepEqual(state(list).recent, [])
  assert.equal(failures()[0].thread.id, 'c')
})

test('fresh confirmation restores undo, then a lost inverse can be checked and retried elsewhere without touching requests', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const { client, failures, state, check } = fixture()
  const requests = [{ id: 'ask', threadId: 'a', status: 'pending' }]
  for (const key of [INBOX_KEY, asksKey('owner')]) client.setQueryData(key, requests)
  const threads = [row('a')]
  await commitSettlement(client, pill, { threads }, { read: offline, write: offline })
  await client.fetchQuery({ queryKey: threadKey('a'), queryFn: async () => row('a', true) })
  check(true)
  assert.deepEqual(failures(), [])
  assert.equal(state(pill).recent.length, 1)
  await commitSettlement(client, pill, { threads, settled: false }, { read: offline, write: offline })
  const retry = failures()[0].operation
  assert.ok(failures()[0].unknown)
  let writes = 0
  const io = { read: async () => row('a', true), write: async () => { writes++; return row('a') } }
  await commitSettlement(client, list, { threads, settled: false, retry, checkOnly: true }, io)
  assert.equal(writes, 0)
  assert.equal(failures()[0].unknown, false)
  assert.equal(failures()[0].settled, false)
  t.mock.timers.tick(2500)
  assert.equal(state(pill).recent.length, 0)
  await commitSettlement(client, 'chat:a', { threads, settled: false, retry }, io)
  assert.equal(writes, 1)
  check(false)
  assert.deepEqual(failures(), [])
  for (const key of [INBOX_KEY, asksKey('owner')]) assert.deepEqual(client.getQueryData(key), requests)
})

test('a rejected settlement cannot inject an absent run into the ordinary open list', async () => {
  const { client, failures } = fixture()
  await commitSettlement(client, pill, { threads: [row('coder')] }, {
    read: async () => ({ ...row('coder'), activeWork: true }), write: offline,
  })
  const open = client.getQueryData<SourcedThread[]>(listedThreadsKey({ mine: false, archived: false }))
  assert.deepEqual(open?.map(item => item.id), ['a', 'b'])
  assert.equal(failures()[0].unknown, false)
})
