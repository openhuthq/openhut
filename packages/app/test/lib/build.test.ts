import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isStale, noteBuild } from '../../src/lib/build.ts'

test('only the first change of a known build prompts for reload', () => {
  const from = (build?: string, cache = 'no-store') => noteBuild(new Headers({ ...build && { 'x-openhut-build': build }, 'cache-control': cache }))
  assert.equal(from(), false)
  assert.equal(from('older', 'private, max-age=31536000, immutable'), false, 'a picture kept from before says nothing about now')
  assert.equal(from('first'), false)
  assert.equal(from('first'), false)
  assert.equal(from('older', 'private, max-age=31536000, immutable'), false)
  assert.equal(isStale(), false)
  assert.equal(from('second'), true)
  assert.equal(from('third'), false)
  assert.equal(isStale(), true)
})
