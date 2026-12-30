import { test } from 'node:test'
import assert from 'node:assert/strict'
import { advance, COMPUTER_STARTING, forget, forward, liveStage, LIVE_WORD, stageOf } from '../../src/features/threads/stage.ts'

test('a reply\'s status only moves forward: once it says Thinking it never goes back to Starting', () => {
  assert.equal(forward({ shown: 'thinking', next: stageOf({ step: 'Starting Ops…', spoke: false }) }), 'thinking')
  assert.equal(forward({ shown: 'starting', next: stageOf({ spoke: false }) }), 'thinking')
  assert.equal(forward({ shown: 'waiting', next: stageOf({ step: 'Starting Ops…', spoke: false }) }), 'starting')
  assert.equal(forward({ shown: 'writing', next: 'thinking' }), 'writing')
  assert.equal(forward({ shown: undefined, next: 'starting' }), 'starting')
})

test('a reply that remounts or replays its stream mid-turn (a reconnect, a refetch) keeps its status: Thinking never goes back to Starting', () => {
  const key = 'th_1:ag_1'
  assert.equal(advance({ key, next: stageOf({ step: 'Starting Ops…', spoke: false }) }), 'starting')
  assert.equal(advance({ key, next: stageOf({ spoke: false }) }), 'thinking')
  assert.equal(advance({ key, next: stageOf({ step: 'Starting Ops…', spoke: false }) }), 'thinking', 'a replayed Starting status after a reconnect')
  assert.equal(stageOf({ step: COMPUTER_STARTING, spoke: false }), 'thinking', 'a computer can start in the middle of a reply')
  forget(key)
  assert.equal(advance({ key, next: stageOf({ step: 'Starting Ops…', spoke: false }) }), 'starting', 'a new turn starts fresh')
})

test('the reply shown right after sending or Retry says Thinking, so the server\'s Starting and then Thinking only move forward', () => {
  forget('t:optimistic')
  assert.equal(LIVE_WORD.idle, 'Thinking')
  assert.equal(advance({ key: 't:optimistic', next: liveStage('idle') }), 'starting')
  assert.equal(advance({ key: 't:optimistic', next: stageOf({ step: 'Starting Release Report…', spoke: false }) }), 'starting')
  assert.equal(advance({ key: 't:optimistic', next: liveStage('thinking') }), 'thinking')
  assert.equal(advance({ key: 't:optimistic', next: stageOf({ step: 'Starting Release Report…', spoke: false }) }), 'thinking')
})
