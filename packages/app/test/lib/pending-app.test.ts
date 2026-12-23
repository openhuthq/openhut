import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { pendingApp } from '../../src/lib/pending-app.ts'

const kept = new Map<string, string>()
const page = { pathname: '/team/allow-app', search: '?client_id=1&sig=2', hash: '' }
Object.assign(globalThis, {
  location: page,
  localStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value), removeItem: (key: string) => kept.delete(key) },
})
beforeEach(() => { kept.clear(); page.hash = '' })
const write = (value: object) => kept.set('openhut.pending-app', JSON.stringify(value))

test('signing in returns to the approve page once', () => {
  assert.equal(pendingApp.save(), true)
  assert.equal(pendingApp.take(), '/team/allow-app?client_id=1&sig=2#signed-in')
  assert.equal(pendingApp.take(), undefined)
})

test('an account that still can’t answer isn’t sent round again', () => {
  page.hash = '#signed-in'
  assert.equal(pendingApp.save(), false)
})

test('an old request, or any other address, is dropped', () => {
  write({ at: Date.now() - 11 * 60_000, path: '/allow-app?x=1' })
  assert.equal(pendingApp.take(), undefined)
  for (const path of ['//evil.example/allow-app?x=1', 'https://evil.example/allow-app?x=1', '/settings', 'javascript:alert(1)//allow-app?']) {
    write({ at: Date.now(), path })
    assert.equal(pendingApp.take(), undefined, path)
  }
})
