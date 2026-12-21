import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('threads live in the pill above the composer, and the bot header has no Threads or Settings button', () => {
  const header = readFileSync(new URL('../../../src/app/routes/bot.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(header, /label="Threads"|Settings for|ThreadsCard/)
  const pill = readFileSync(new URL('../../../src/features/threads/components/tracked-threads.tsx', import.meta.url), 'utf8')
  assert.match(pill, /<ThreadsList botId=\{botId\}/)
})
