import { test } from 'node:test'
import assert from 'node:assert/strict'
import { botsPath, inAppPath, navigate } from '../../src/lib/router.ts'

const link = (href: string, here: string, more: { target?: string; download?: boolean } = {}) => inAppPath({ href, target: more.target ?? '', download: more.download ?? false, here })

test('a link to a screen stays in the page on every origin the app runs on', () => {
  assert.equal(link('/bots/ag_1', 'https://app.openhut.dev/'), '/bots/ag_1')
  assert.equal(link('/bots/ag_1/memory', 'https://localhost/bots/ag_1'), '/bots/ag_1/memory')
  assert.equal(link('/connections?open=pg', 'http://localhost:5173/'), '/connections?open=pg')
})

test('links that leave the app, open elsewhere, download or only jump to a hash are left to the browser', () => {
  assert.equal(link('https://slack.com/apps', 'https://app.openhut.dev/'), undefined)
  assert.equal(link('mailto:help@openhut.dev', 'https://app.openhut.dev/'), undefined)
  assert.equal(link('/api/threads/th_1/files?path=a', 'https://app.openhut.dev/bots/ag_1'), undefined)
  assert.equal(link('/settings/models', 'https://app.openhut.dev/', { target: '_blank' }), undefined)
  assert.equal(link('/report.csv', 'https://app.openhut.dev/', { download: true }), undefined)
  assert.equal(link('#top', 'https://app.openhut.dev/bots/ag_1'), undefined)
  assert.equal(link('', 'https://app.openhut.dev/'), undefined)
})

test('under an organization path, links inside it stay in the page without the prefix, and other organizations are left to the browser', () => {
  const based = (href: string) => inAppPath({ href, target: '', download: false, here: 'https://cloud.openhut.dev/acme/bots/ag_1', base: '/acme' })
  assert.equal(based('/acme/settings/general'), '/settings/general')
  assert.equal(based('/acme/connections?open=pg'), '/connections?open=pg')
  assert.equal(based('/side/bots'), undefined)
  assert.equal(based('/acme/api/export'), undefined)
})

test('choosing sibling threads leaves one child above the original parent, without a transient picker', t => {
  const parent = '/bots/bot'
  const first = parent + '/threads/one'
  const second = parent + '/threads/two'
  const stack: { path: string; state: unknown }[] = [{ path: parent + '?new', state: null }]
  const current = () => stack.at(-1)!
  const location = new URL('http://localhost' + current().path)
  const sync = () => { location.href = 'http://localhost' + current().path }
  const history = {
    get state() { return current().state },
    replaceState(state: unknown, _: string, path: string) { stack.pop(); stack.push({ state, path }); sync() },
    pushState(state: unknown, _: string, path: string) { stack.push({ state, path }); sync() },
    back() { stack.pop(); sync() },
  }
  const globals = { location, history, dispatchEvent: () => true }
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => { if (original) Object.defineProperty(globalThis, key, original); else Reflect.deleteProperty(globalThis, key) })
  }
  navigate(parent + '?new&open=threads:bot', true)
  navigate(first)
  navigate(first + '?open=threads:bot', true)
  navigate(second)
  assert.deepEqual(stack.map(item => item.path), [parent + '?new=', second])
  navigate(second + '/a/preview')
  assert.deepEqual(history.state, { from: second })
  history.back()
  assert.equal(location.pathname, second)
  history.back()
  assert.equal(location.pathname, parent)
  assert.ok(location.searchParams.has('new'))
  assert.ok(!location.searchParams.has('open'))
})

test('an old /agents link lands on the same /bots page, keeping the rest of the path', () => {
  assert.equal(botsPath('/agents'), '/bots')
  assert.equal(botsPath('/agents/ag_1'), '/bots/ag_1')
  assert.equal(botsPath('/agents/ag_1/threads/th_2/a/art_3'), '/bots/ag_1/threads/th_2/a/art_3')
  assert.equal(botsPath('/agents?new=1'), '/bots?new=1')
  assert.equal(botsPath('/agentsmith'), '/agentsmith')
  assert.equal(botsPath('/settings/agents'), '/settings/agents')
  assert.equal(botsPath('/bots/ag_1'), '/bots/ag_1')
})
