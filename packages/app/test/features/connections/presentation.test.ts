import { test } from 'node:test'
import assert from 'node:assert/strict'
import { accountNote } from '../../../src/features/connections/presentation.ts'

test('a repeated service title is removed without dropping the account or scopes', () => {
  assert.equal(accountNote({ title: 'Gmail', note: 'Gmail · maya@example.com · Read only' }), 'maya@example.com · Read only')
  assert.equal(accountNote({ title: 'Gmail', note: 'Gmail' }), '')
})

test('custom connection names retain the service and account', () => {
  assert.equal(accountNote({ title: 'Support', note: 'Gmail · support@example.com' }), 'Gmail · support@example.com')
  assert.equal(accountNote({ title: 'Reports', note: 'reports.example.com' }), 'reports.example.com')
})
