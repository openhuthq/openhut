import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('the DM attaches threads to messages without a floating picker', () => {
  const header = readFileSync(new URL('../../../src/app/routes/bot.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(header, /label="Threads"|Settings for/)
  const chat = readFileSync(new URL('../../../src/features/threads/components/chat.tsx', import.meta.url), 'utf8')
  assert.match(chat, /\(thread.id === bot.id \|\| thread.savedChat\) && !row.live \? <MessageThread/)
  const card = readFileSync(new URL('../../../src/features/threads/components/message-thread.tsx', import.meta.url), 'utf8')
  assert.match(card, /<ThreadLine thread=\{thread\}/)
})
