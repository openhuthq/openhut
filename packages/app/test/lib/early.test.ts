import { test } from 'node:test'
import assert from 'node:assert/strict'
import { asked } from '../../src/lib/early.ts'

const answer = (text: string, status = 200) => Promise.resolve(new Response(text, { status }))
const ask = async (path: string, method?: string) => (await asked({ path, method }))?.text()

test('what the page asked for early is used once, and nothing stale is used after a sign-out', async () => {
  globalThis.early = { '/api/me': answer('early'), '/api/bots': answer('early'), '/api/install': Promise.resolve(undefined) }
  assert.deepEqual([await ask('/api/me'), await ask('/api/me')], ['early', undefined])
  assert.deepEqual([await ask('/api/bots', 'POST'), await ask('/api/bots')], [undefined, undefined], 'the list changed since')
  assert.equal(await ask('/api/install'), undefined, 'the early request never got through')

  globalThis.early = { '/api/me': answer('signed out', 401), '/api/bots': answer('signed out', 401) }
  assert.deepEqual([await ask('/api/me'), await ask('/api/bots')], ['signed out', undefined])
})
