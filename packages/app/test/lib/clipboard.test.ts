import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyText } from '../../src/lib/clipboard.ts'

test('copy reports success only after the clipboard accepts the exact text', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  t.after(() => {
    if (descriptor) Object.defineProperty(navigator, 'clipboard', descriptor)
    else Reflect.deleteProperty(navigator, 'clipboard')
  })
  const clipboard = (value: unknown) => Object.defineProperty(navigator, 'clipboard', { configurable: true, value })
  clipboard(undefined)
  assert.equal(await copyText('private'), false)
  clipboard({ writeText: () => Promise.reject(new Error('Denied')) })
  assert.equal(await copyText('private'), false)
  const writes: string[] = []
  clipboard({ writeText: async (text: string) => { writes.push(text) } })
  assert.equal(await copyText('one\ntwo'), true)
  assert.deepEqual(writes, ['one\ntwo'])
})
