import { test } from 'node:test'
import assert from 'node:assert/strict'
import { linkRef } from '../../src/components/link-ref.ts'

test('Google links wear the icon of the Google app they open', () => {
  assert.equal(linkRef('https://mail.google.com/mail/u/0/#drafts/abc')?.brand, 'gmail')
  assert.equal(linkRef('https://docs.google.com/spreadsheets/d/1/edit')?.brand, 'google')
  assert.equal(linkRef('https://drive.google.com/file/d/1')?.brand, 'drive')
  assert.equal(linkRef('https://docs.google.com/document/d/1')?.brand, 'google_sign_in')
  assert.equal(linkRef('https://github.com/a/b/pull/3')?.brand, 'github')
})
