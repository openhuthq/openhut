import { test } from 'node:test'
import assert from 'node:assert/strict'
import { returnTo, withHut, withoutHut, type Hut } from '../../src/lib/huts.ts'

const a: Hut = { origin: 'http://127.0.0.1:8799', name: 'OpenHut', website: null }
const b: Hut = { origin: 'http://localhost:8800', name: 'OpenHut', website: null }

test('huts stay in the order they were added, a known one is updated in place, and signing out removes only that hut', () => {
  assert.deepEqual(withHut({ huts: [a, b], hut: { ...b, name: 'Ops' } }), [a, { ...b, name: 'Ops' }])
  assert.deepEqual(withHut({ huts: [a], hut: b }), [a, b])
  assert.deepEqual(withoutHut({ huts: [a, b], origin: a.origin }), [b])
  assert.deepEqual(withoutHut({ huts: [b], origin: a.origin }), [b])
})

test('back from an expired code for a hut you signed out of returns to the hut you are in, else the last one left', () => {
  assert.equal(returnTo({ huts: [b], instance: b.origin }), b.origin)
  assert.equal(returnTo({ huts: [b], instance: a.origin }), b.origin)
  assert.equal(returnTo({ huts: [], instance: a.origin }), undefined)
  assert.equal(returnTo({ huts: [a, b], instance: a.origin, avoid: a.origin }), b.origin)
})
