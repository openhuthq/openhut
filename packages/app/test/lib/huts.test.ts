import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CLOUD, hutAt, launchTo, ordered, hutOf, placeOf, returnTo, signInUrl, withHut, withoutHut, type Hut } from '../../src/lib/huts.ts'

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

const acme: Hut = { origin: 'https://cloud.openhut.dev/acme', name: 'Acme', website: null }
const side: Hut = { origin: 'https://cloud.openhut.dev/side', name: 'Side', website: null }

test('two cloud orgs on one host stay two huts, and a legacy bare-origin save gives way to the org it was', () => {
  assert.deepEqual(withHut({ huts: [acme], hut: side }), [acme, side])
  assert.deepEqual(withHut({ huts: [a, { ...acme, origin: 'https://cloud.openhut.dev' }], hut: acme }), [a, acme])
  assert.deepEqual(withoutHut({ huts: [acme, side], origin: acme.origin }), [side])
})

test('the switcher names a cloud org Cloud and a self-hosted hut by its host', () => {
  assert.equal(placeOf(acme.origin), 'Cloud')
  assert.equal(placeOf(b.origin), 'localhost:8800')
})

test('a scanned code signs in on a root install and on a cloud org, and nothing else counts', () => {
  assert.ok(signInUrl('https://agents.example.com/api/phone-codes/ohp_abc'))
  assert.ok(signInUrl('https://cloud.openhut.dev/acme/api/phone-codes/ohp_abc'))
  assert.equal(signInUrl('https://cloud.openhut.dev/acme/api/sessions'), undefined)
  assert.equal(signInUrl('javascript:alert(1)'), undefined)
})

test('the huts list puts the hut you are in first, and a host from the shell finds its hut', () => {
  assert.deepEqual(ordered({ huts: [a, b, acme], here: b.origin }), [b, a, acme])
  assert.deepEqual(ordered({ huts: [a, b], here: undefined }), [a, b])
  assert.equal(hutAt({ huts: [a, b], host: 'localhost:8800' }), b)
  assert.equal(hutAt({ huts: [acme, side], host: 'cloud.openhut.dev' }), acme)
  assert.equal(hutAt({ huts: [a], host: 'gone.example' }), undefined)
})

test('the launcher opens the saved hut, else Cloud sign-in; a scan, add, unreachable or huts link stays in the launcher', () => {
  assert.equal(launchTo({ instance: acme.origin, search: '' }), `${acme.origin}/`)
  assert.equal(launchTo({ instance: undefined, search: '' }), `${CLOUD}/`)
  for (const search of ['?scan', '?scan=now', '?add=x', '?unreachable=h', '?huts']) assert.equal(launchTo({ instance: undefined, search }), undefined)
})

test('a sign-in code names its hut: the origin plus any base path', () => {
  assert.equal(hutOf(new URL('https://cloud.openhut.dev/acme/api/phone-codes/abc')), 'https://cloud.openhut.dev/acme')
  assert.equal(hutOf(new URL('http://10.0.0.5:8080/api/phone-codes/abc')), 'http://10.0.0.5:8080')
})
