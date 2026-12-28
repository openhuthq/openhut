import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('the DM has no floating thread picker', () => {
  const header = readFileSync(new URL('../../../src/app/routes/bot.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(header, /label="Threads"|Settings for/)
})
