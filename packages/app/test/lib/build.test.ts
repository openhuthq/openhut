import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isStale, noteBuild } from '../../src/lib/build.ts'

test('only the first change of a known build prompts for reload', () => {
  assert.equal(noteBuild(null), false)
  assert.equal(noteBuild('first'), false)
  assert.equal(noteBuild(''), false)
  assert.equal(noteBuild('first'), false)
  assert.equal(isStale(), false)
  assert.equal(noteBuild('second'), true)
  assert.equal(noteBuild('third'), false)
  assert.equal(isStale(), true)
})
