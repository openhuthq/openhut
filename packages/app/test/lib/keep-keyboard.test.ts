import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clearSent, commitsFirst } from '../../src/lib/taps.ts'

test('sending clears the composer in place, so its textarea never loses focus', () => {
  const calls: string[] = []
  const box = { value: 'hi there', focus: () => calls.push('focus'), blur: () => calls.push('blur'), dispatchEvent: (event: Event) => { calls.push(event.type); return true } }
  clearSent(box)
  assert.equal(box.value, '')
  assert.deepEqual(calls, ['input'])
})

test('the phone shell commits typing before a form submits, except in the composer, which keeps the keyboard up', () => {
  const field = { matches: () => true }
  const form = (keeps: boolean) => ({ contains: () => true, hasAttribute: (name: string) => keeps && name === 'data-keeps-keyboard' })
  assert.equal(commitsFirst({ form: form(false), field }), true)
  assert.equal(commitsFirst({ form: form(true), field }), false)
  assert.equal(commitsFirst({ form: form(false), field: { matches: () => false } }), false)
})
