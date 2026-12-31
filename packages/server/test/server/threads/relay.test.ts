import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import type { UIMessageChunk } from 'ai'
import { bot, type ChatEvent } from '../../../src/core/bot.ts'
import { relay } from '../../../src/server/threads/relay.ts'

async function said(events: ChatEvent[]) {
  const chat = mock.method(bot, 'chat', async function* () { yield* events })
  const chunks: UIMessageChunk[] = []
  const agent = { id: 'ag_relay', name: 'Ops', model: 'claude:opus' } as never
  const problem = await relay({ agent, session: 's', message: { id: 'msg_1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] }, signal: new AbortController().signal, writer: { write: (chunk) => chunks.push(chunk) } })
  chat.mock.restore()
  return { problem, shown: chunks.flatMap((chunk) => chunk.type === 'text-delta' ? [chunk.delta] : chunk.type.startsWith('data-') && chunk.type !== 'data-status' ? [chunk.type] : []) }
}

const words = (delta: string): ChatEvent => ({ type: 'text', delta })
const end: ChatEvent = { type: 'done', finish: 'stop', ended: true } as ChatEvent

test('what a broken try wrote goes only when the next try writes', async () => {
  assert.deepEqual(await said([words('It is'), { type: 'again' }, { type: 'again' }, words('It was'), end]), { problem: undefined, shown: ['It is', 'data-again', 'It was'] })
  const none = await said([words('It is'), { type: 'again' }, end])
  assert.deepEqual(none.shown, ['It is'])
  assert.match(none.problem ?? '', /without an answer/)
})
