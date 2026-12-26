import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('split panel uses right-side overlay drawer on medium widths, preserves tabs, and respects 360px chat floor', () => {
  const split = readFileSync(new URL('../../src/components/split-panel.tsx', import.meta.url), 'utf8')
  assert.match(split, /export const MIN_CHAT = 360/)
  assert.match(split, /Dialog size="sheet"/)
  assert.match(split, /children\(\{ sheet: true, tabs, onClose \}\)/)
  const head = readFileSync(new URL('../../src/components/window.tsx', import.meta.url), 'utf8')
  assert.match(head, /const inlineTabs = !phone && !!tabs/)
})

test('browser float and computer empty state are wired in bot route', () => {
  const bot = readFileSync(new URL('../../src/app/routes/bot.tsx', import.meta.url), 'utf8')
  assert.match(bot, /BrowserFloat/)
  assert.match(bot, /ComputerEmpty/)
  assert.match(bot, /onFloat=/)
})
