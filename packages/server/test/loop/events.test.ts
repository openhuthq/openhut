import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reasonOf } from '../../src/loop/index.ts'
import { modelFailure } from '../../src/server/threads/relay.ts'

test('a failed model call says why and what to do next', () => {
  const said = (detail?: string, model = 'claude:sonnet') => modelFailure({ bot: { name: 'Rawi', model }, message: reasonOf({ reason: 'model_error', detail }), now: Date.parse('2026-12-29T09:00:00Z') })
  const limited = '429 {"type":"error","error":{"type":"rate_limit_error","message":"This request would exceed your account\'s rate limit. Please try again later."},"request_id":"req_1"}'
  assert.equal(said(limited), 'Claude can\'t take more requests right now. Try again in a few minutes, or pick another model in Rawi\'s settings.')
  assert.match(said('401 {"type":"error","error":{"type":"authentication_error","message":"Invalid bearer token"}}', 'codex:gpt-6-sol'), /^ChatGPT isn't connected any more\. .*Settings › AI Providers\.$/)
  assert.match(said('529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'), /^Claude can't take more requests right now/)
  for (const down of ['The upstream sent nothing for 60 seconds.', '502 {"error":{"message":"The upstream didn\'t answer (ECONNRESET)."}}', 'Connection error.']) assert.match(said(down), /^Claude isn't answering right now\. Try again/)
  assert.match(said('402 {"error":{"message":"Insufficient credits"}}', 'openrouter:x/y'), /^OpenRouter is out of credits\. Add some there/)
  assert.equal(said('400 {"error":{"message":"No model \\"x\\". Pick another."}}'), 'Rawi\'s model failed: No model "x".')
  assert.equal(said(), 'Claude stopped before it answered. Ask again, or pick another model in Rawi\'s settings.')
})
