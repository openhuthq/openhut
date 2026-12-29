import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toolLabel } from '../../src/lib/tool-label.ts'

test('a request to add a key reads as plain words', () => {
  assert.equal(toolLabel('add_secret', 'now'), 'add a key')
  assert.equal(toolLabel('add_webhook', 'now'), 'add a webhook')
})

test('a request with a saved key names where it went, not the address', () => {
  assert.equal(toolLabel('api.x.com GET /2/tweets'), 'Called api.x.com')
  assert.equal(toolLabel('api.x.com POST /2/tweets', 'now'), 'call api.x.com')
})

test('git work names the repository as it is written', () => {
  assert.equal(toolLabel('github fetch from acme/web-site'), 'Read code in acme/web-site')
  assert.equal(toolLabel('github push to acme/web-site', 'now'), 'push to acme/web-site')
})
