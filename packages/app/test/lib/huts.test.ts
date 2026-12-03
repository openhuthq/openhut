import { test } from 'node:test'
import assert from 'node:assert/strict'
import { returnTo, withHut, withoutHut, type Hut } from '../../src/lib/huts.ts'

const a: Hut = { origin: 'http://127.0.0.1:8799', name: 'OpenHut', website: null }
const b: Hut = { origin: 'http://localhost:8800', name: 'OpenHut', website: null }

test('a signed-in hut goes first and is never listed twice; signing out removes only that hut', () => {
  assert.deepEqual(withHut({ huts: [a, b], hut: b }), [b, a])
  assert.deepEqual(withoutHut({ huts: [a, b], origin: a.origin }), [b])
  assert.deepEqual(withoutHut({ huts: [b], origin: a.origin }), [b])
})

test('back from an expired code for a hut you signed out of returns to the hut you are in, else the last one left', () => {
  assert.equal(returnTo({ huts: [b], instance: b.origin }), b.origin)
  assert.equal(returnTo({ huts: [b], instance: a.origin }), b.origin)
  assert.equal(returnTo({ huts: [], instance: a.origin }), undefined)
  assert.equal(returnTo({ huts: [a, b], instance: a.origin, avoid: a.origin }), b.origin)
})
