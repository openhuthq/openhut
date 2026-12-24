import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setupName } from '../../src/features/auth/setup-name.ts'

test('setup accepts an optional team suggestion without taking credentials or placeholders from the link', () => {
  assert.equal(setupName('#team=North%20%26%20Star'), 'North & Star')
  assert.equal(setupName('#team=فريق+عمان'), 'فريق عمان')
  for (const hash of ['', '#email=someone', '#team=Team+4', '#team=owner%40acme.com', '#team=https://site.com', '#team=' + 'x'.repeat(81)]) {
    assert.equal(setupName(hash), '')
  }
})
