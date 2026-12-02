import assert from 'node:assert/strict'
import test from 'node:test'
import { connectedPath, firstPicks } from '../../../src/features/connections/for-agent.ts'

test('an app added from an agent is pre-checked for that agent on Who can use', () => {
  const path = connectedPath({ connectionId: 'cn_1', agentId: 'ag_cos' })
  assert.equal(path, '/connections/cn_1?connected=1&for=ag_cos')
  const forAgent = new URLSearchParams(path.split('?')[1]).get('for')
  assert.deepEqual(firstPicks({ editable: ['ag_ops', 'ag_cos'], forAgent }), ['ag_cos'])
})

test('an app added from Settings, or for an agent you cannot edit, pre-checks the first agent you can edit', () => {
  assert.equal(connectedPath({ connectionId: 'cn_1' }), '/connections/cn_1?connected=1')
  assert.deepEqual(firstPicks({ editable: ['ag_ops', 'ag_cos'], forAgent: null }), ['ag_ops'])
  assert.deepEqual(firstPicks({ editable: ['ag_ops'], forAgent: 'ag_cos' }), ['ag_ops'])
  assert.deepEqual(firstPicks({ editable: [], forAgent: 'ag_cos' }), [])
})
