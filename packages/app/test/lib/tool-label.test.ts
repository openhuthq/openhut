import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toolLabel } from '../../src/lib/tool-label.ts'

test('a request to add a key reads as plain words', () => {
  assert.equal(toolLabel('add_secret', 'now'), 'add a key')
  assert.equal(toolLabel('add_webhook', 'now'), 'add a webhook')
})
