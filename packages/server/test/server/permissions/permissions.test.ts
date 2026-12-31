import { test } from 'node:test'
import assert from 'node:assert/strict'
import { permissions } from '../../../src/server/permissions/permissions.ts'
import type { ToolSpec } from '../../../src/server/integrations/connector.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { addPeople } from '../people.ts'

const spec = (extra: Partial<ToolSpec>): ToolSpec => ({ name: 'tool', description: '', schema: {}, ...extra })

test('an inner action takes its own setting, else its group\'s, else its default; unlabeled ones ask', async () => {
  await migrate()
  await addPeople({ id: 'usr_permsunit', email: 'unit@example.com', role: 'owner', removed_at: null })
  await db.insertInto('agent').values({ id: 'ag_permsunit', name: 'Unit', owner_id: 'usr_permsunit', instructions: '#', model: 'claude:sonnet', net: 75, channel_key: 'k', awake: false }).execute()
  await db.insertInto('connection').values({ id: 'cn_permsunit1', kind: 'mcp', name: 'DigitalOcean', owner_id: 'usr_permsunit', config: '{}' }).execute()
  const actor = { id: 'usr_permsunit', email: 'unit@example.com', role: 'owner' as const }
  const at = { botId: 'ag_permsunit', connectionId: 'cn_permsunit1' }
  const read = spec({ name: 'databases/db-cluster-list', annotations: { readOnlyHint: true } })
  const remove = spec({ name: 'databases/db-cluster-delete', annotations: { destructiveHint: true } })
  const unknown = spec({ name: 'apps/app-mystery' })
  const decide = (each: ToolSpec) => permissions.decide({ ...at, spec: each })
  assert.deepEqual([await decide(read), await decide(remove), await decide(unknown)], ['allow', 'ask', 'ask'])
  await permissions.set({ actor, ...at, tools: ['*delete'], state: 'allow' })
  await permissions.set({ actor, ...at, tools: ['*read'], state: 'ask' })
  assert.deepEqual([await decide(read), await decide(remove)], ['ask', 'allow'])
  await db.updateTable('tool_rule').set({ state: 'deny' }).where('agent_id', '=', at.botId).where('tool', '=', '*read').execute()
  assert.equal(await decide(read), 'ask')
  await permissions.set({ actor, ...at, tools: [read.name], state: 'allow' })
  assert.equal(await decide(read), 'allow')
  await db.deleteFrom('tool_rule').where('agent_id', '=', at.botId).execute()
})
