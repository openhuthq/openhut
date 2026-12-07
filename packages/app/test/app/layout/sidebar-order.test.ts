import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pinned } from '../../../src/app/layout/sidebar-order.ts'

const contact = (id: string, featured = false) => ({ agent: { id, featured, profile: id === 'ag_eggchief' ? 'egghead' : null } })

test('the Chief of Staff is always the first pin, then the pinned agents in their order', () => {
  const contacts = [contact('ag_a', true), contact('ag_b'), contact('ag_eggchief'), contact('ag_c', true)]
  assert.deepEqual(pinned(contacts).map(({ agent }) => agent.id), ['ag_eggchief', 'ag_a', 'ag_c'])
  assert.deepEqual(pinned([contact('ag_eggchief', false)]).map(({ agent }) => agent.id), ['ag_eggchief'])
})

