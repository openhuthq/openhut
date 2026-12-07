import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ChatMessage } from '@openhut/common/threads/thread.ts'
import { previewOf } from '../../../src/server/threads/thread-service.ts'

const said = (id: string, role: 'user' | 'assistant', text: string, metadata: Record<string, unknown> = {}) =>
  ({ id, by: role, message: { id, role, parts: [{ type: 'text', text }], metadata } as ChatMessage })

test('a failed reply is the preview only while nothing came after it', () => {
  const failed = said('2', 'assistant', 'Chief of Staff is waiting for your OK to use OpenHut credits.', { failed: true })
  assert.equal(previewOf([said('1', 'user', 'Hi'), failed]), 'Chief of Staff is waiting for your OK to use OpenHut credits.')
  assert.equal(previewOf([said('1', 'user', 'Hi'), failed, said('3', 'user', 'Yes', { silent: true })]), 'Hi')
  assert.equal(previewOf([said('1', 'user', 'Hi'), failed, said('3', 'assistant', 'Done.')]), 'Done.')
})
