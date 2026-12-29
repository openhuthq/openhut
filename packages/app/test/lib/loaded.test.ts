import { test } from 'node:test'
import assert from 'node:assert/strict'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { onceLoaded } from '../../src/lib/loaded.ts'

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

test('a chat whose data is all here shows at once', () => {
  const client = new QueryClient()
  client.setQueryData(['threads'], [])
  let shown = false
  onceLoaded({ client, images: () => [], done: () => { shown = true } })
  assert.equal(shown, true)
})

test('a chat shows once, after its first loads and the ones they start', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const load = (key: string, after?: () => void) => new QueryObserver(client, { queryKey: [key], queryFn: async () => { await pause(30); after?.(); return key } }).subscribe(() => undefined)
  let shown = 0
  const off = [load('threads', () => { off.push(load('run')) })]
  onceLoaded({ client, images: () => [], done: () => { shown += 1 } })
  await pause(45)
  assert.equal(shown, 0)
  await pause(120)
  assert.equal(shown, 1)
  assert.equal(client.getQueryData(['run']), 'run')
  off.forEach((stop) => stop())
  client.clear()
})

test('a request that never answers holds the chat for three seconds at most', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const client = new QueryClient()
  const stop = new QueryObserver(client, { queryKey: ['stuck'], queryFn: () => new Promise(() => undefined) }).subscribe(() => undefined)
  let shown = false
  onceLoaded({ client, images: () => [], done: () => { shown = true } })
  t.mock.timers.tick(2999)
  assert.equal(shown, false)
  t.mock.timers.tick(1)
  assert.equal(shown, true)
  stop()
  client.clear()
})

test('a chat does not wait for a query that draws nothing', async () => {
  const client = new QueryClient()
  const observe = (key: string, meta?: { unseen: boolean }) => new QueryObserver(client, { queryKey: [key], queryFn: () => new Promise(() => undefined), meta }).subscribe(() => undefined)
  const unseen = observe('face', { unseen: true })
  let shown = 0
  onceLoaded({ client, images: () => [], done: () => { shown += 1 } })
  assert.equal(shown, 1)
  const seen = observe('thread')
  const stop = onceLoaded({ client, images: () => [], done: () => { shown += 1 } })
  assert.equal(shown, 1)
  stop()
  unseen()
  seen()
  client.clear()
})
