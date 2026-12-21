import { test } from 'node:test'
import assert from 'node:assert/strict'
import { byCreation, lastEnd, previewOf } from '../../../src/app/layout/bot-progress.ts'

test('a bot row shows its newest message and when it came, the main thread included', () => {
  const bot = { id: 'ag_1', name: 'CI Police', instructions: '# CI Police' }
  const main = { id: 'ag_1', title: 'CI Police', preview: 'Release pieces passed.', updatedAt: '2026-11-27T09:00:00Z' }
  assert.deepEqual(previewOf({ bot, threads: [main] }), { text: 'Release pieces passed.', at: '2026-11-27T09:00:00Z' })
  const newer = { id: 'th_a', title: 'Stripe payout failed', preview: 'Checking the payout…', updatedAt: '2026-11-27T10:00:00Z' }
  assert.deepEqual(previewOf({ bot, threads: [main, newer] }), { text: 'Checking the payout…', at: '2026-11-27T10:00:00Z' })
  assert.equal(previewOf({ bot, threads: [{ ...newer, preview: '' }] }).text, 'Stripe payout failed')
})

test('a bot with no messages shows what it does as one plain line, without markdown or its own name', () => {
  const instructions = '# CI Police\n\nCI Police\n\n## How it works\n\n**GitHub** pins a [release](https://x.dev) and `watches`\n- the _pieces_ build\n\n'
  assert.deepEqual(previewOf({ bot: { id: 'ag_1', name: 'CI Police', instructions }, threads: [] }), { text: 'How it works GitHub pins a release and watches the pieces build', at: undefined })
  assert.equal(previewOf({ bot: { id: 'ag_1', name: 'Ops', instructions: '# Ops' }, threads: [] }).text, 'Say hello')
})

test('the sidebar keeps bots in the order they were made, oldest first, whatever they are doing', () => {
  const contact = (id: string, createdAt: string, busyAt: string) => ({ agent: { id, createdAt }, threads: [{ updatedAt: busyAt }] })
  const list = [contact('ag_c', '2026-11-03T00:00:00Z', '2026-11-27T10:00:00Z'), contact('ag_a', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'), contact('ag_b', '2026-11-01T00:00:00Z', '2026-11-27T11:00:00Z')]
  assert.deepEqual(byCreation(list).map((each) => each.agent.id), ['ag_a', 'ag_b', 'ag_c'])
})

test('a bot row shows that bot’s own last turn, not when its shared thread last changed', () => {
  const threads = [
    { ends: [{ agentId: 'ops', at: '2026-12-03T01:00:00.000Z' }, { agentId: 'chief', at: '2026-12-03T05:00:00.000Z' }] },
    { ends: [{ agentId: 'ops', at: '2026-12-03T02:00:00.000Z' }] },
  ]
  assert.equal(lastEnd({ botId: 'ops', threads })?.at, '2026-12-03T02:00:00.000Z')
  assert.equal(lastEnd({ botId: 'growth', threads }), undefined)
})

test('a bot row keeps its failed mark and time when the thread it failed in is archived', () => {
  const failed = { ends: [{ agentId: 'chief', at: '2026-12-03T05:00:00.000Z', outcome: 'failed' }] }
  const older = { ends: [{ agentId: 'chief', at: '2026-12-03T04:00:00.000Z', outcome: 'done' }, { agentId: 'ops', at: '2026-12-03T06:00:00.000Z', outcome: 'done' }] }
  assert.deepEqual(lastEnd({ botId: 'chief', threads: [older, failed] }), failed.ends[0])
})
