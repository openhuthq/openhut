import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fitColumns, staysWhole, wholeColumn } from '../../src/features/threads/table-fit.ts'

test('a table too wide for its room shrinks only its widest columns, to one shared width', () => {
  assert.deepEqual(fitColumns({ widths: [90, 40, 200, 60], room: 300 }), [90, 40, 110, 60])
  assert.deepEqual(fitColumns({ widths: [90, 40, 200, 60], room: 270 }), [85, 40, 85, 60])
})

test('a table that fits keeps every width', () => {
  assert.deepEqual(fitColumns({ widths: [50, 60], room: 200 }), [50, 60])
})

test('a date, an amount or a number keeps its whole width and no column gets too narrow to read, so the table scrolls', () => {
  assert.deepEqual(fitColumns({ widths: [90, 300, 300], whole: [true], room: 200 }), [90, 80, 80])
  for (const text of ['2026-12-03', '3/12/26', 'Dec 3, 2026', '3 December', 'Thu, 3 Dec 09:00', '4.5', '$18,240.00', 'INV-2026-1184', '100 GB']) assert.equal(staysWhole(text), true, text)
  for (const text of ['Marketing', '12 orders', 'We moved the launch to December 3 because of the audit']) assert.equal(staysWhole(text), false, text)
  assert.equal(wholeColumn(['$18,240.00', 'Free']), true)
  assert.equal(wholeColumn(['$18,240.00', 'We moved the launch to December 3']), false)
})

test('a column is never narrower than its longest word, and the others give the room', () => {
  assert.deepEqual(fitColumns({ widths: [200, 300, 300], words: [110, 60, 60], room: 300 }), [110, 95, 95])
  assert.deepEqual(fitColumns({ widths: [60, 300], words: [60, 120], room: 100 }), [60, 120])
})

test('a table that scrolls anyway keeps its columns as wide as their words, up to a limit', () => {
  assert.deepEqual(fitColumns({ widths: [90, 100, 100], natural: [90, 130, 900], whole: [true], room: 200 }), [90, 130, 240])
  assert.deepEqual(fitColumns({ widths: [90, 40, 200, 60], natural: [90, 40, 700, 60], room: 300 }), [90, 40, 110, 60])
})
