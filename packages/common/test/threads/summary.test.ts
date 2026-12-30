import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summaryOf, triedOnly } from '../../src/threads/summary.ts'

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

test('a command described as an order doesn\'t mix with steps told in the past', () => {
  const step = (tool: string, label: string, past = label) => ({ id: label, tool, app: null, label, past, kind: 'other' as const, status: 'done' as const, ms: 1 })
  const check = step('terminal', 'List the workspace')
  assert.equal(summaryOf({ ms: 1, calls: [step('write_file', 'Write a file', 'Wrote a file'), check] }), 'Wrote a file and ran a command')
  assert.equal(summaryOf({ ms: 1, calls: [check, step('terminal', 'Run the tests')] }), 'List the workspace and run the tests')
  assert.equal(summaryOf({ ms: 1, calls: [step('github_list_issues', 'List the open issues'), check] }), 'List the open issues and list the workspace')
})

test('a command that answered no is not trouble, and a step that says what went wrong is', () => {
  assert.equal(triedOnly({ status: 'failed' } as never), true)
  assert.equal(triedOnly({ status: 'failed', error: 'The command ran too long.' } as never), false)
  assert.equal(triedOnly({ status: 'done' } as never), false)
})
