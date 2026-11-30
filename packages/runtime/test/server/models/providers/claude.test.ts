import { test } from 'node:test'
import assert from 'node:assert/strict'
import { harnessEnv } from '../../../../src/server/models/providers/claude.ts'

test('Claude Code goes through the same broker route and sign-in as Hermes, with only the agent token in its env', () => {
  assert.deepEqual(harnessEnv({ gateway: 'http://gw:8081', token: 'agent-token' }), { CLAUDE_CODE_OAUTH_TOKEN: 'agent-token', ANTHROPIC_BASE_URL: 'http://gw:8081/u/anthropic' })
})
