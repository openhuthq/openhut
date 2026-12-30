import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SecretValue } from '../../src/bots/secret.ts'

test('a key keeps no space or line break copied along with it', () => {
  assert.equal(SecretValue.parse(' sk-live-1 \n'), 'sk-live-1')
  assert.equal(SecretValue.safeParse('  ').success, false)
  assert.equal(SecretValue.safeParse('one\ntwo').success, false)
})
