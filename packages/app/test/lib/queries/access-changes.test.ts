import { test } from 'node:test'
import assert from 'node:assert/strict'
import { QueryClient } from '@tanstack/react-query'
import { saveChanges } from '../../../src/lib/queries/access-changes.ts'
import { ACCESS_CHANGES_KEY } from '../../../src/lib/query-keys.ts'

const agents = ['A', 'B', 'C'].map((name) => ({ id: name, name }))

test('access changes keep partial failures across navigation and clear only retried agents', async () => {
  const client = new QueryClient()
  const scope = { client, connectionId: 'connection', kind: 'access' } as const
  const last = Promise.withResolvers<void>()
  const calls: string[] = []
  const pending = saveChanges({ ...scope, agents, apply: async (id) => {
    calls.push(id)
    if (id === 'C') await last.promise
    if (id !== 'B') throw new Error('Rejected')
  } })
  const rows = (items: typeof agents, pending: boolean) => items.map((agent) => ({ agent, connectionId: 'connection', kind: 'access', pending }))
  await saveChanges({ ...scope, agents, apply: async (id) => calls.push(id) })
  assert.deepEqual(client.getQueryData(ACCESS_CHANGES_KEY), rows(agents, true))
  last.resolve()
  await pending
  assert.deepEqual(client.getQueryData(ACCESS_CHANGES_KEY), rows([agents[0], agents[2]], false))
  await saveChanges({ ...scope, agents: [agents[0]], apply: async (id) => calls.push(id) })
  assert.deepEqual(client.getQueryData(ACCESS_CHANGES_KEY), rows([agents[2]], false))
  assert.deepEqual(calls, ['A', 'B', 'C', 'A'])
  client.clear()
})

test('an unrelated permission change does not clear a failed access change', async () => {
  const client = new QueryClient()
  const scope = { client, connectionId: 'connection', agents: [agents[0]] }
  await saveChanges({ ...scope, kind: 'access', apply: async () => { throw new Error('Rejected') } })
  await saveChanges({ ...scope, kind: 'permissions', apply: async () => true })
  assert.deepEqual(client.getQueryData(ACCESS_CHANGES_KEY), [{ agent: agents[0], connectionId: 'connection', kind: 'access', pending: false }])
  client.clear()
})
