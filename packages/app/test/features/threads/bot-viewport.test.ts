import { test } from 'node:test'
import assert from 'node:assert/strict'
import { botAnchor } from '../../../src/features/threads/bot-viewport.ts'


test('anchor prefers the pressed or focused visible survivor and retains partial offsets', () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ id: String(i), top: (i - 9) * 44 - 17, height: 44 }))
  for (const removed of [0, 9, 10, 12, 29]) {
    const next = new Set(rows.filter((_, i) => i !== removed).map(row => row.id))
    const first = removed === 9 ? rows[10] : rows[9]
    assert.equal(botAnchor(rows, next, 132), first)
    assert.equal(botAnchor(rows, next, 132, '10'), removed === 10 ? first : rows[10])
    assert.equal(botAnchor(rows, next, 132, '18'), first)
  }
  assert.equal(botAnchor(rows, new Set(['0']), 132), undefined)
  assert.equal(botAnchor(rows, new Set(), 132), undefined)
})
