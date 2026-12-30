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

test('a file split by semicolons or tabs gets its columns too', () => {
  assert.deepEqual(parseCsv('Name;Price\nLatte;3,50'), [['Name', 'Price'], ['Latte', '3,50']])
  assert.deepEqual(parseCsv('a\tb\n1,5\t2'), [['a', 'b'], ['1,5', '2']])
})
