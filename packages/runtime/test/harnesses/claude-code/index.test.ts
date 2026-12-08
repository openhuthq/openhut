import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { agent } from '../../../src/core/agent.ts'
import { promptOf } from '../../../src/harnesses/claude-code/index.ts'
import { instructions, settings } from '../../../src/harnesses/claude-code/settings.ts'
import { resolveSlots } from '../../../src/server/models/model-slots.ts'
import { agentd } from '../../../src/server/platform/agentd.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { addPeople } from '../../server/people.ts'
import { acpSessions } from '../../../src/harnesses/acp-sessions.ts'

await migrate()
const slots = resolveSlots({ model: 'claude:opus', catalog: () => [] })
const ctx = {
  agent: { id: 'ag_ccindex1', name: 'Coder', instructions: 'Fix the CI.', slots, net: 31, code_execution: true, web_browser: false, harness: 'claude-code' as const },
  gateway: 'http://10.9.31.1:8081', token: 'tok', channelKey: 'k'.repeat(32), connections: [], secrets: [{ name: 'NPM', hosts: ['registry.npmjs.org'] }],
}

test('settings.json reaches the model through the Claude provider\'s broker route and sign-in, like Hermes, with no key in the container', () => {
  const parsed = JSON.parse(settings(ctx))
  assert.equal(parsed.model, 'opus')
  assert.deepEqual(parsed.permissions.defaultMode, 'bypassPermissions')
  assert.ok(parsed.permissions.deny.includes('CronCreate'))
  assert.equal(parsed.disableAllHooks, true)
  assert.equal(parsed.env.ANTHROPIC_BASE_URL, 'http://10.9.31.1:8081/u/anthropic')
  assert.equal(parsed.env.CLAUDE_CODE_OAUTH_TOKEN, 'tok')
  assert.equal(parsed.env.OPENHUT_AGENT_TOKEN, 'tok')
  assert.match(parsed.env.OPENHUT_SECRET_NPM, /openhut-secret-NPM/)
  assert.ok(!JSON.stringify(parsed).includes('sk-ant'))
})

test('CLAUDE.md is every plugin\'s instructions, then pulls in our MEMORY.md', () => {
  const body = instructions(ctx)
  assert.match(body, /## How you talk/)
  assert.ok(body.trimEnd().endsWith('@/opt/data/memories/MEMORY.md'))
})

test('a message becomes ACP prompt blocks, images included', () => {
  assert.deepEqual(promptOf({ role: 'user', content: 'hi' }), [{ type: 'text', text: 'hi' }])
  assert.deepEqual(promptOf({ role: 'user', content: [{ type: 'text', text: 'look' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] }), [
    { type: 'text', text: 'look' }, { type: 'image', mimeType: 'image/png', data: 'AAAA' },
  ])
})

test('agent.setup sends a Claude Code agent\'s files to agentd under its harness, and a Hermes agent\'s under hermes', async () => {
  const sent: { harness?: string; files: Record<string, string> }[] = []
  const applied = mock.method(agentd, 'apply', async (x: { id: string; harness?: string; files: Record<string, string> }) => { sent.push(x); return { applied: x.id, change: 'none' as const } })
  await agent.setup({ ctx, browser: false, running: true })
  await agent.setup({ ctx: { ...ctx, agent: { ...ctx.agent, harness: undefined } }, browser: false, running: true })
  applied.mock.restore()
  assert.deepEqual(sent.map((each) => [each.harness, Object.keys(each.files).sort()]), [
    ['claude-code', ['CLAUDE.md', 'settings.json']],
    ['hermes', ['.env', 'SOUL.md', 'auth.json', 'config.yaml', 'restart.key']],
  ])
})

test('agent.chat runs the harness the agent row names', async () => {
  await addPeople({ id: 'usr_ccindex', email: 'cc@example.com', role: 'owner', removed_at: null })
  await db.insertInto('agent').values({ id: 'ag_ccindex1', name: 'Coder', owner_id: 'usr_ccindex', instructions: '#', model: 'claude:opus', net: 31, channel_key: seal('k'.repeat(32)), harness: 'claude-code' }).execute()
  const asked = mock.method(acpSessions, 'get', async () => { throw new Error('reached claude code') })
  const events = agent.chat({ agent: { id: 'ag_ccindex1', name: 'Coder', net: 31, channel_key: 'x' }, session: 'ag_ccindex1', message: { role: 'user', content: 'hi' }, system: '', signal: new AbortController().signal })
  await assert.rejects(events.next(), /reached claude code/)
  asked.mock.restore()
})
