import { test } from 'node:test'
import assert from 'node:assert/strict'
import { conversations, pinned } from '../../../src/app/layout/sidebar-order.ts'

const contact = (id: string, featured = false) => ({ agent: { id, featured } })

test('the Chief of Staff is always the first pin, then the pinned agents in their order', () => {
  const contacts = [contact('ag_a', true), contact('ag_b'), contact('ag_eggchief'), contact('ag_c', true)]
  assert.deepEqual(pinned(contacts).map(({ agent }) => agent.id), ['ag_eggchief', 'ag_a', 'ag_c'])
  assert.deepEqual(pinned([contact('ag_eggchief', false)]).map(({ agent }) => agent.id), ['ag_eggchief'])
})

test('threads and agents share one list, newest agent reply first', () => {
  const list = conversations({
    threads: [{ at: '2026-12-01T09:00:00Z', row: 'th_old' }, { at: '2026-12-01T11:00:00Z', row: 'th_new' }],
    agents: [{ at: '2026-12-01T10:00:00.000Z', contact: 'ag_mid' }],
  })
  assert.deepEqual(list.map((item) => 'row' in item ? item.row : item.contact), ['th_new', 'ag_mid', 'th_old'])
})
