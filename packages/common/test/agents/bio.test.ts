import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as z from 'zod/mini'
import { UpdateAgent } from '../../src/agents/agent.ts'

test('a job is trimmed, one line and at most 120 characters', () => {
  assert.deepEqual(z.parse(UpdateAgent, { bio: '  Watches logs for alerts ' }), { bio: 'Watches logs for alerts' })
  assert.deepEqual(z.parse(UpdateAgent, { bio: '' }), { bio: '' })
  assert.equal(z.safeParse(UpdateAgent, { bio: 'a\nb' }).success, false)
  assert.equal(z.safeParse(UpdateAgent, { bio: 'a'.repeat(121) }).success, false)
})
