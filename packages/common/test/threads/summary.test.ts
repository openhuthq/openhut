import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summaryOf } from '../../src/threads/summary.ts'

test('the finished line fits the room it has, one step and a number at the least', () => {
  const line = (past: string[], room?: number) => summaryOf({ ms: 1, calls: past.map((past, id) => ({ id: String(id), tool: 't', app: null, label: past, past, kind: 'other', status: 'done', ms: 1 })) }, room)
  const short = ['Read the sheet', 'Checked the sums', 'Wrote it down']
  const long = ['Found the late invoices', 'Wrote the reminders', 'Asked before emailing']
  assert.equal(line(short, 44), 'Read the sheet, checked the sums and 1 more')
  assert.equal(line(long, 44), 'Found the late invoices and 2 more')
  assert.equal(line(long), 'Found the late invoices, wrote the reminders and 1 more')
  assert.equal(line(['Looked up the invoices from November', 'Looked up the invoices from October'], 44), 'Looked up the invoices from November and 1 more')
  assert.equal(line(['Marked the changes ready.', 'Merged them.', 'Waited...']), 'Marked the changes ready, merged them and 1 more')
})
