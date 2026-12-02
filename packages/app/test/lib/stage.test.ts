import { test } from 'node:test'
import assert from 'node:assert/strict'
import { forward, stageOf } from '../../src/lib/stage.ts'

test('a reply\'s status only moves forward: once it says Thinking it never goes back to Starting', () => {
  assert.equal(forward({ shown: 'thinking', next: stageOf({ step: 'Starting Ops…', spoke: false }) }), 'thinking')
  assert.equal(forward({ shown: 'starting', next: stageOf({ spoke: false }) }), 'thinking')
  assert.equal(forward({ shown: 'waiting', next: stageOf({ step: 'Starting Ops…', spoke: false }) }), 'starting')
  assert.equal(forward({ shown: 'writing', next: 'thinking' }), 'writing')
  assert.equal(forward({ shown: undefined, next: 'starting' }), 'starting')
})
