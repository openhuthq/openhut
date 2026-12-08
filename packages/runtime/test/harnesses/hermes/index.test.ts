import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { agent as hermes } from '../../../src/core/agent.ts'
import { agentd } from '../../../src/server/platform/agentd.ts'

const paths: string[] = []
mock.method(agentd, 'write', async ({ path }: { path: string }) => { paths.push(path); return { path: path === 'home/uploads/a.txt' ? 'home/uploads/a-2.txt' : path } })

test('a person\'s write lands at the Hermes path and returns where it was saved', async () => {
  assert.deepEqual(await hermes.content.write({ id: 'ag_driver00', ref: { kind: 'memory', name: 'USER' }, body: 'Likes tea', create: true }), { kind: 'memory', name: 'USER' })
  assert.deepEqual(await hermes.content.write({ id: 'ag_driver00', ref: { kind: 'skill', name: 'research/arxiv' }, body: 'x' }), { kind: 'skill', name: 'research/arxiv' })
  assert.deepEqual(await hermes.content.write({ id: 'ag_driver00', ref: { kind: 'upload', name: 'a.txt' }, body: 'x' }), { kind: 'file', name: 'uploads/a-2.txt' })
  assert.deepEqual(paths, ['memories/USER.md', 'skills/research/arxiv/SKILL.md', 'home/uploads/a.txt'])
})
