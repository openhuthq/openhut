import { test } from 'node:test'
import assert from 'node:assert/strict'

const entries: { path: string; state: unknown }[] = [{ path: '/', state: null }]
let at = 0
const later: (() => void)[] = []
const waiting: (() => void)[] = []
const settle = () => { while (later.length) later.shift()!() }
const here = () => new URL(entries[at].path, 'https://app.openhut.dev')
Object.assign(globalThis, {
  location: { get pathname() { return here().pathname }, get search() { return here().search }, assign: () => undefined },
  history: {
    get state() { return entries[at].state },
    pushState(state: unknown, _: string, path: string) { entries.splice(at + 1, entries.length, { path, state }); at += 1 },
    replaceState(state: unknown, _: string, path?: string) { entries[at] = { path: path ?? entries[at].path, state } },
    back() { later.push(() => { at -= 1; waiting.splice(0).forEach((run) => run()) }) },
  },
  addEventListener: (name: string, run: () => void) => { if (name === 'popstate') waiting.push(run) },
  dispatchEvent: () => true,
})

const { leave, navigate, open, underneath } = await import('../../src/lib/router.ts')

test('closing a connection reached from Settings › Connections goes back to that page, search and all, not to the Connections root', () => {
  navigate('/settings')
  navigate('/settings/connections', true)
  history.replaceState({ ...(history.state as object), query: 'click' }, '')
  navigate('/connections/new/clickhouse')
  leave('/connections')
  settle()
  assert.equal(location.pathname, '/settings/connections')
  assert.equal((history.state as { query: string }).query, 'click')
})

test('a connection opened straight from a link falls back to the Connections root', () => {
  entries.splice(0, entries.length, { path: '/connections/new/github', state: null })
  at = 0
  leave('/connections')
  settle()
  assert.equal(location.pathname, '/connections')
})

test('Settings › Connections › a connection › its Who can use page: back pops exactly one page each time', () => {
  entries.splice(0, entries.length, { path: '/', state: null })
  at = 0
  navigate('/settings')
  navigate('/settings/connections', true)
  navigate('/connections/c_excalidraw?connected=1', location.pathname.startsWith('/connections/new/'))
  leave('/connections')
  settle()
  assert.equal(location.pathname, '/settings/connections')
  navigate('/connections/new/clickhouse')
  navigate('/connections/c_clickhouse?connected=1', location.pathname.startsWith('/connections/new/'))
  leave('/connections')
  settle()
  assert.equal(location.pathname, '/settings/connections')
})

test('opening and closing a window over a chat keeps the app the chat is about', () => {
  entries.splice(0, entries.length, { path: '/bots/ag_1?app=art_1', state: null })
  at = 0
  open('skills:sk_1')
  assert.equal(location.search, '?app=art_1&open=skills%3Ask_1')
  open()
  settle()
  assert.equal(location.search, '?app=art_1')
})

test('the browser’s Back closes a window opened over a page, and closing it leaves nothing behind', () => {
  entries.splice(0, entries.length, { path: '/inbox', state: null }, { path: '/bots/ag_1', state: { from: '/inbox' } })
  at = 1
  open('templates')
  open('templates:ops')
  history.back()
  settle()
  assert.equal(location.pathname + location.search, '/bots/ag_1')
  open('templates')
  open()
  settle()
  assert.equal(at, 1)
  leave('/')
  settle()
  assert.equal(location.pathname, '/inbox')
})

test('switching rows inside a window keeps one step back, and a page picked under it replaces that page', () => {
  entries.splice(0, entries.length, { path: '/bots/ag_1', state: null })
  at = 0
  navigate('/bots/ag_1/setup')
  navigate('/bots/ag_1/setup/routines', true)
  open('routines:rt_1')
  open('routines:rt_2')
  history.back()
  settle()
  assert.equal(location.pathname + location.search, '/bots/ag_1/setup/routines')
  open('skills:one')
  underneath(() => navigate('/bots/ag_1/setup/webhooks', true))
  settle()
  assert.deepEqual([at, location.pathname + location.search], [1, '/bots/ag_1/setup/webhooks'])
  leave('/')
  settle()
  assert.equal(location.pathname, '/bots/ag_1')
})

test('going somewhere right after closing a window lands there, with the page under it one step back', () => {
  entries.splice(0, entries.length, { path: '/bots/ag_1', state: null })
  at = 0
  open('templates')
  open()
  navigate('/bots/ag_2')
  settle()
  assert.equal(location.pathname, '/bots/ag_2')
  history.back()
  settle()
  assert.equal(location.pathname + location.search, '/bots/ag_1')
})
