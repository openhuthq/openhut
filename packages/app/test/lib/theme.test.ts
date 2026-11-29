import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveTheme } from '../../src/lib/theme.ts'

test('System follows the computer; Light and Dark ignore it', () => {
  assert.equal(resolveTheme({ theme: 'system', systemDark: true }), 'dark')
  assert.equal(resolveTheme({ theme: 'system', systemDark: false }), 'light')
  assert.equal(resolveTheme({ theme: 'light', systemDark: true }), 'light')
  assert.equal(resolveTheme({ theme: 'dark', systemDark: false }), 'dark')
})
