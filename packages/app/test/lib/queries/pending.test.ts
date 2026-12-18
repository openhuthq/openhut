import { test } from 'node:test'
import assert from 'node:assert/strict'
import { withPending } from '../../../src/lib/queries/pending.ts'

test('an agent edit stays on screen while it saves, even when a stale list lands', () => {
  const stale = [{ id: 'ag_1', name: 'AI QA', featured: false }, { id: 'ag_2', name: 'Egghead', featured: true }]
  const shown = withPending({ agents: stale, pending: [{ id: 'ag_1', body: { featured: true } }] })
  assert.deepEqual(shown?.map((agent) => agent.featured), [true, true])
  assert.equal(withPending({ agents: stale, pending: [] }), stale, 'nothing pending keeps the list as it is')
  assert.deepEqual(withPending({ agents: stale, pending: [{ id: 'ag_1', body: { featured: true } }, { id: 'ag_1', body: { featured: false } }] })?.[0]?.featured, false, 'the latest edit wins')
})
