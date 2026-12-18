import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../../../src/app/layout/sidebar.tsx', import.meta.url), 'utf8')

test('the sidebar shows no update card: updates live only in Settings › Admin', () => {
  assert.doesNotMatch(source, /update-pill|UpdateEverything|updatesQuery|updateAvailable/)
})

test('Who has access puts the access icon first so the reversed touch row shows it on the right', () => {
  assert.ok(source.includes('<I icon={accessIcons[accessOf(agent)]} size={16} />Who has access'))
})
