import { test } from 'node:test'
import assert from 'node:assert/strict'
import { closeConnection, openConnection } from '../../../src/features/connections/connection-route.ts'

function browser(phone: boolean) {
  const calls: string[] = []
  const history = {
    state: null as { from: string } | null,
    pushState(state: { from: string }, _: string, path: string) {
      history.state = state
      calls.push(`push ${path}`)
    },
    replaceState(_: unknown, title: string, path: string) {
      calls.push(`replace ${path}`)
    },
    back() { calls.push('back') },
  }
  Object.assign(globalThis, {
    history,
    location: new URL('https://example.com/bots/research?thread=survey'),
    matchMedia: () => ({ matches: phone }),
    dispatchEvent: () => true,
  })
  return calls
}

test('phone connection opens above the thread and X goes back one entry', () => {
  const calls = browser(true)
  openConnection('ask_1')
  closeConnection()
  assert.deepEqual(calls, ['push /bots/research?thread=survey&open=connect%3Aask_1', 'back'])
})

test('X on a direct link stays in the app even with no previous entry', () => {
  const calls = browser(true)
  location.search = '?open=connect%3Aask_1'
  closeConnection()
  assert.deepEqual(calls, ['replace /bots/research'])
})

test('on a desktop the browser\'s Back closes it too, and it takes the place of a window that is already open', () => {
  const calls = browser(false)
  openConnection('ask_1')
  closeConnection()
  assert.deepEqual(calls, ['push /bots/research?thread=survey&open=connect%3Aask_1', 'back'])
  location.search = '?open=setup'
  openConnection('ask_1')
  assert.equal(calls.at(-1), 'replace /bots/research?open=connect%3Aask_1')
})
