import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('the header pill has a settings tooltip and no thread toggle', () => {
  const source = readFileSync(new URL('../../../../src/features/threads/components/thread-head.tsx', import.meta.url), 'utf8')
  const pill = source.slice(source.indexOf('function PanelButton'), source.indexOf('\n}\n', source.indexOf('function PanelButton')))
  assert.match(pill, /<Tooltip label="Bot settings">/)
  assert.doesNotMatch(pill, /onToggle|Show threads|ArrowRight01Icon/)
})
