import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pictureOf } from '../../../src/server/team/team-service.ts'

test('a sign-in picture is kept only when it is a plain https address', () => {
  assert.equal(pictureOf('https://lh3.googleusercontent.com/a/abc=s96-c'), 'https://lh3.googleusercontent.com/a/abc=s96-c')
  for (const bad of ['http://example.com/a.png', 'javascript:alert(1)', 'https://x.com/"onerror=alert(1)', `https://x.com/${'a'.repeat(2001)}`, 42, undefined]) assert.equal(pictureOf(bad), undefined)
})
