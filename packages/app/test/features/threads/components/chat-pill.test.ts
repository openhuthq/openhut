import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('the chat header name pill opens the agent’s settings instead of toggling threads', () => {
  const source = readFileSync(new URL('../../../../src/features/threads/components/chat.tsx', import.meta.url), 'utf8')
  const pill = source.slice(source.indexOf('function PanelButton'), source.indexOf('\n}\n', source.indexOf('function PanelButton')))
  assert.match(pill, /<a href=\{agentPath\(\{ agentId: agent\.id, dialog: 'setup', detail: 'general' \}\)\}/)
  assert.match(pill, /<Tooltip label="Agent settings">/)
  assert.doesNotMatch(pill, /onToggle|Show threads|ArrowRight01Icon/)
})
