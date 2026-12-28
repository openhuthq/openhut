import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checked, plugins } from '../../src/core/plugins.ts'
import { definePlugin, defineTool } from '../../src/core/plugin.ts'
import { sql } from 'kysely'
import { db, migrate } from '../../src/server/platform/db.ts'

test('two plugins with the same tool name fail at boot', () => {
  const ping = defineTool({ description: 'Ping.', input: {}, run: async () => 'pong' })
  assert.throws(() => checked([definePlugin({ name: 'a', tools: { ping } }), definePlugin({ name: 'b', tools: { ping } })]), /Two plugins define the tool ping/)
})

test('every openhut tool comes from exactly one plugin', () => {
  const names = plugins().flatMap((plugin) => Object.keys(plugin.tools ?? {}))
  assert.equal(new Set(names).size, names.length)
})

test('migrate makes the core tables, then each plugin\'s, in list order', async () => {
  await migrate()
  await migrate()
  const tables = (await sql<{ name: string }>`select table_name as name from information_schema.tables where table_schema = 'public'`.execute(db)).rows.map((row) => row.name)
  for (const table of ['org', 'account', 'member', 'session', 'code', 'agent', 'agent_access', 'message', 'channel', 'connection', 'connection_access', 'tool_call', 'tool_rule', 'agent_key', 'ask', 'routine', 'webhook', 'delivery', 'webhook_thread', 'avatar', 'github_intro', 'artifact', 'artifact_file', 'app_signin', 'app_hosting', 'team_app', 'thread_link', 'delegation', 'push_device', 'mcp_app', 'agent_skill', 'memory_page', 'memory_change']) assert.ok(tables.includes(table), table)
  for (const old of ['subagent', 'coder_run', 'coder_note']) await sql`create table ${sql.table(old)} (id text)`.execute(db)
  await migrate()
  const left = (await sql<{ name: string }>`select table_name as name from information_schema.tables where table_schema = 'public'`.execute(db)).rows.map((row) => row.name)
  for (const old of ['subagent', 'coder_run', 'coder_note']) assert.ok(!left.includes(old), `${old} is dropped at boot`)
  const owners = plugins().filter((plugin) => plugin.migrate).map((plugin) => plugin.name)
  assert.deepEqual(owners, ['chat', 'channels', 'delegations', 'connections', 'keys', 'asks', 'inbox', 'post', 'github', 'artifacts', 'apps', 'skills'])
})

test('the plugins serve their own API routes', () => {
  const served = Object.fromEntries(plugins().filter((plugin) => plugin.routes).map((plugin) => [plugin.name, Object.keys(plugin.routes?.() ?? {})]))
  assert.deepEqual(served.inbox, ['/api/briefings', '/api/routines', '/api/webhooks', '/inbox'])
  assert.deepEqual(served.chat, ['/api/threads', '/api/chat-identities'])
  assert.deepEqual(served.github, ['/api/bots', '/api/github-app'])
  assert.deepEqual(served.apps, ['/api/team-apps'])
  assert.deepEqual(served.artifacts, ['/api/artifacts', '/api/shared-artifacts', '/a'])
  assert.deepEqual(served.delegations, ['/api/delegations'])
  assert.equal(served.progress, undefined)
  assert.ok(served.connections.includes('/api/connection-access'))
})
