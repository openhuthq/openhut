import { test } from 'node:test'
import assert from 'node:assert/strict'

const entries: { path: string; state: unknown }[] = [{ path: '/', state: null }]
let at = 0
const here = () => new URL(entries[at].path, 'https://app.openhut.dev')
Object.assign(globalThis, {
  location: { get pathname() { return here().pathname }, get search() { return here().search }, assign: () => undefined },
  history: {
    get state() { return entries[at].state },
    pushState(state: unknown, _: string, path: string) { entries.splice(at + 1, entries.length, { path, state }); at += 1 },
    replaceState(state: unknown, _: string, path?: string) { entries[at] = { path: path ?? entries[at].path, state } },
    back() { at -= 1 },
  },
  addEventListener: () => undefined,
  dispatchEvent: () => true,
})

const { leave, navigate } = await import('../../src/lib/router.ts')

test('closing an app page reached from Settings › Apps goes back to that page, search and all, not to the Apps root', () => {
  navigate('/settings')
  navigate('/settings/apps', true)
  history.replaceState({ ...(history.state as object), query: 'click' }, '')
  navigate('/connections/new/clickhouse')
  leave('/connections')
  assert.equal(location.pathname, '/settings/apps')
  assert.equal((history.state as { query: string }).query, 'click')
})

test('an app page opened straight from a link falls back to the Apps root', () => {
  entries.splice(0, entries.length, { path: '/connections/new/github', state: null })
  at = 0
  leave('/connections')
  assert.equal(location.pathname, '/connections')
})

test('Settings › Apps › an app › its Who can use page: back pops exactly one page each time', () => {
  entries.splice(0, entries.length, { path: '/', state: null })
  at = 0
  navigate('/settings')
  navigate('/settings/apps', true)
  navigate('/connections/c_excalidraw?connected=1', location.pathname.startsWith('/connections/new/'))
  leave('/connections')
  assert.equal(location.pathname, '/settings/apps')
  navigate('/connections/new/clickhouse')
  navigate('/connections/c_clickhouse?connected=1', location.pathname.startsWith('/connections/new/'))
  leave('/connections')
  assert.equal(location.pathname, '/settings/apps')
})
