import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fitColumns } from '../../src/features/threads/table-fit.ts'

test('a table too wide for its room shrinks only its widest columns, to one shared width', () => {
  assert.deepEqual(fitColumns({ widths: [90, 40, 200, 60], room: 300 }), [90, 40, 110, 60])
  assert.deepEqual(fitColumns({ widths: [90, 40, 200, 60], room: 250 }), [75, 40, 75, 60])
})

test('a table that fits keeps every width', () => {
  assert.deepEqual(fitColumns({ widths: [50, 60], room: 200 }), [50, 60])
})
