import { test } from 'node:test'
import assert from 'node:assert/strict'
import { oldPath } from '../../../src/server/platform/old-paths.ts'

test('old /api/agents and /api/agent-keys calls reach the bot routes; everything else is left alone', () => {
  assert.equal(oldPath('/api/agents'), '/api/bots')
  assert.equal(oldPath('/api/agents?x=1'), '/api/bots?x=1')
  assert.equal(oldPath('/api/agents/ag_1/face'), '/api/bots/ag_1/face')
  assert.equal(oldPath('/api/agent-keys/sec_1'), '/api/bot-keys/sec_1')
  assert.equal(oldPath('/api/agentsx'), '/api/agentsx')
  assert.equal(oldPath('/api/bots/ag_1'), '/api/bots/ag_1')
  assert.equal(oldPath('/agents/ag_1'), '/agents/ag_1')
})
