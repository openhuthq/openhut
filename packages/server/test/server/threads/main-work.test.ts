import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mainTurns } from '../../../src/server/threads/main-work.ts'

const copied = (parts: { type: string; text?: string; data?: unknown }[]) => mainTurns.copyOf({ reply: { id: 'msg_1', role: 'assistant', parts, metadata: {} }, taskId: 'th_1', lead: 'ag_1' })?.parts.map((part) => part.text)
const step = { type: 'data-step', data: {} }
const log = { type: 'data-calls', data: [] }

test('an answer goes to the chat without its log, even when a step came after the last words', () => {
  assert.deepEqual(copied([{ type: 'text', text: 'Looking.' }, step, { type: 'text', text: 'All green.' }]), ['All green.'])
  assert.deepEqual(copied([{ type: 'text', text: 'All green.' }, step, log]), ['All green.'])
  assert.equal(copied([step, log]), undefined)
})
