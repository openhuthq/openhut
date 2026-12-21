import { test } from 'node:test'
import assert from 'node:assert/strict'
import { QueryClient } from '@tanstack/react-query'
import { addThread } from '../../src/db/add-thread.ts'
import type { ThreadWithMessages } from '../../src/db/threads.ts'
import type { SourcedThread } from '../../src/lib/places.ts'
import { threadKey } from '../../src/lib/query-keys.ts'

test('the new thread opens with the sent message, and still loads the real one', () => {
  const client = new QueryClient()
  addThread({ client, thread: { id: 'new', agentId: 'agent', title: 'new' } as SourcedThread, text: 'Draft the launch note' })
  const shown = client.getQueryData<ThreadWithMessages>(threadKey('new'))
  assert.equal(shown?.id, 'new')
  assert.deepEqual(shown?.messages.map((message) => [message.role, message.parts]), [['user', [{ type: 'text', text: 'Draft the launch note' }]]])
  assert.equal(client.getQueryState(threadKey('new'))?.isInvalidated, true)
  client.clear()
})
