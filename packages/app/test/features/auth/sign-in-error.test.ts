import { test } from 'node:test'
import assert from 'node:assert/strict'
import { signInError } from '../../../src/features/auth/sign-in-error.ts'

test('the login page explains the last error Google sent, falling back to the first', () => {
  assert.match(signInError('?error=google&error=signup_disabled')!.message, /Open your invite link first/)
  assert.match(signInError('?error=google&error=account_not_linked')!.message, /can’t sign in here/)
  assert.match(signInError('?error=team')!.message, /isn’t on this team/)
  assert.match(signInError('?error=phone')!.message, /phone code/)
  assert.equal(signInError('?joined=1'), undefined)
})
