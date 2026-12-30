import assert from 'node:assert/strict'
import test from 'node:test'
import { firstPicks } from '../../../src/features/connections/for-bot.ts'

test('a new connection goes to the bot it was made for, or to the only bot there is, never to one nobody picked', () => {
  assert.deepEqual(firstPicks({ editable: ['ag_a', 'ag_b'], forBot: 'ag_b' }), ['ag_b'])
  assert.deepEqual(firstPicks({ editable: ['ag_a'], forBot: null }), ['ag_a'])
  assert.deepEqual(firstPicks({ editable: ['ag_a', 'ag_b'], forBot: null }), [])
})
