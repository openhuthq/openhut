import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCsv } from '../../src/features/threads/csv.ts'

test('a CSV splits into rows and fields, keeping quoted commas, quotes and line breaks', () => {
  const text = 'Name,Firm,Note\r\n"Doe, Jane",Acme,"Said ""yes""\nthen left"\n\nBob,,plain\n'
  assert.deepEqual(parseCsv(text), [['Name', 'Firm', 'Note'], ['Doe, Jane', 'Acme', 'Said "yes"\nthen left'], ['Bob', '', 'plain']])
})

test('a stray quote inside a field stays as text, and a last row without a line break is kept', () => {
  assert.deepEqual(parseCsv('a,5" screen\nb,c'), [['a', '5" screen'], ['b', 'c']])
})
