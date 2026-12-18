import { test } from 'node:test'
import assert from 'node:assert/strict'
import { QueryClient } from '@tanstack/react-query'
import { addThread } from '../../../../src/features/threads/api/add-thread.ts'
import { listedThreadsKey, threadKey, THREADS_KEY } from '../../../../src/lib/query-keys.ts'
import type { SourcedThread } from '../../../../src/lib/places.ts'
import type { ThreadWithMessages } from '../../../../src/features/threads/api/threads.ts'

const thread = (id: string) => ({ id, agentId: 'agent', title: id } as SourcedThread)
const ids = (client: QueryClient, key: readonly unknown[]) => client.getQueryData<SourcedThread[]>(key)?.map((each) => each.id)

test('a new thread shows at once in the Threads card and the See all list, once', () => {
  const client = new QueryClient()
  const listed = listedThreadsKey({ mine: false, archived: false })
  client.setQueryData(THREADS_KEY, [thread('old')])
  client.setQueryData(listed, [thread('old')])
  addThread({ client, thread: thread('new'), text: 'Draft the launch note' })
  addThread({ client, thread: thread('new'), text: 'Draft the launch note' })
  assert.deepEqual(ids(client, THREADS_KEY), ['new', 'old'])
  assert.deepEqual(ids(client, listed), ['new', 'old'])
  client.clear()
})

test('a list not loaded yet stays unloaded', () => {
  const client = new QueryClient()
  addThread({ client, thread: thread('new'), text: 'Draft the launch note' })
  assert.equal(client.getQueryData(THREADS_KEY), undefined)
  client.clear()
})

test('the new thread opens with the sent message, and still loads the real one', () => {
  const client = new QueryClient()
  addThread({ client, thread: thread('new'), text: 'Draft the launch note' })
  const shown = client.getQueryData<ThreadWithMessages>(threadKey('new'))
  assert.equal(shown?.id, 'new')
  assert.deepEqual(shown?.messages.map((message) => [message.role, message.parts]), [['user', [{ type: 'text', text: 'Draft the launch note' }]]])
  assert.equal(client.getQueryState(threadKey('new'))?.isInvalidated, true)
  client.clear()
})
