import { test } from 'node:test'
import assert from 'node:assert/strict'
import { remainingText } from '../../../src/features/inbox/ask-progress.ts'

test('single requests and completed groups have no progress footer', () => {
  assert.equal(remainingText([{ status: 'open' }]), '')
  assert.equal(remainingText([{ status: 'done' }, { status: 'declined' }]), '')
})

test('only open requests count toward the remaining total', () => {
  const open = { status: 'open' }
  assert.equal(remainingText([open, open]), '2 remaining')
  assert.equal(remainingText([{ status: 'expired' }, open, { status: 'done' }]), '1 remaining')
})
