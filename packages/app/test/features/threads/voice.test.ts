import { test } from 'node:test'
import assert from 'node:assert/strict'
import { meterLevel, problemOf, spaced, wav } from '../../../src/features/threads/voice.ts'

test('a wav is a 16 kHz mono 16-bit file with clipped samples', async () => {
  const file = wav(new Float32Array([0, 1, -1, 2]))
  const view = new DataView(await file.arrayBuffer())
  const text = (at: number) => String.fromCharCode(...new Uint8Array(view.buffer, at, 4))
  assert.equal(file.type, 'audio/wav')
  assert.equal(view.byteLength, 44 + 8)
  assert.deepEqual([text(0), text(8), text(12), text(36)], ['RIFF', 'WAVE', 'fmt ', 'data'])
  assert.deepEqual([view.getUint32(4, true), view.getUint16(22, true), view.getUint32(24, true), view.getUint16(34, true), view.getUint32(40, true)], [44, 1, 16000, 16, 8])
  assert.deepEqual([0, 1, 2, 3].map((index) => view.getInt16(44 + index * 2, true)), [0, 32767, -32767, 32767])
})

test('a failed transcription maps to what the person can do next', () => {
  assert.equal(problemOf({ status: 409, payload: { reason: 'no-key' } }), 'no-key')
  assert.equal(problemOf({ status: 402, payload: null }), 'no-credits')
  assert.equal(problemOf({ status: 502, payload: { reason: 'rejected-key' } }), 'rejected-key')
  assert.equal(problemOf({ status: 429, payload: {} }), 'rate-limit')
  assert.equal(problemOf({ status: 500, payload: { reason: 'nonsense' } }), 'failed')
})

test('dictated words get a space from the text around them', () => {
  assert.equal(spaced({ before: '', text: 'hi', after: '' }), 'hi')
  assert.equal(spaced({ before: 'say', text: 'hi', after: 'now' }), ' hi ')
  assert.equal(spaced({ before: 'say ', text: 'hi', after: ' now' }), 'hi')
})

test('the phone meter suppresses noise and clips peaks', () => {
  assert.equal(meterLevel(0.001), 0)
  assert.ok(meterLevel(0.25) > 0.45 && meterLevel(0.25) < 0.5)
  assert.equal(meterLevel(1.1), 1)
})
