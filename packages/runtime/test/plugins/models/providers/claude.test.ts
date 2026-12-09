import { test } from 'node:test'
import assert from 'node:assert/strict'
import { claude } from '../../../../src/plugins/models/providers/claude.ts'

test('a Claude plan model is sent to the Messages API by its full id', () => {
  assert.equal(claude.route({ gateway: 'http://gw', model: 'opus' }).model, 'claude-opus-5-5')
  assert.equal(claude.route({ gateway: 'http://gw', model: 'claude-sonnet-5-5' }).model, 'claude-sonnet-5-5')
})
