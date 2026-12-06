import { test } from 'node:test'
import assert from 'node:assert/strict'
import { slugOf } from '../../src/lib/org-slug.ts'

test('an organization’s address follows its name', () => {
  assert.equal(slugOf('Acme'), 'acme')
  assert.equal(slugOf('  Mo’s Team!  '), 'mo-s-team')
  assert.equal(slugOf('Café Crème'), 'cafe-creme')
  assert.equal(slugOf('---'), '')
  assert.equal(slugOf(`${'a'.repeat(39)} b`), 'a'.repeat(39))
})
