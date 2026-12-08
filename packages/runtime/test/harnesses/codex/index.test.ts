import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { agent } from '../../../src/core/agent.ts'
import { resolveSlots } from '../../../src/server/models/model-slots.ts'
import { agentd } from '../../../src/server/platform/agentd.ts'
import { migrate } from '../../../src/server/platform/db.ts'

await migrate()
const ctxFor = (model: string) => ({
  agent: { id: 'ag_cxindex1', name: 'Coder', instructions: 'Fix the CI.', slots: resolveSlots({ model, catalog: () => [] }), net: 32, code_execution: true, web_browser: false, harness: 'codex' as const },
  gateway: 'http://10.9.32.1:8081', token: 'tok', channelKey: 'k'.repeat(32), connections: [], secrets: [],
})

async function filesOf(model: string): Promise<Record<string, string>> {
  let files: Record<string, string> = {}
  const applied = mock.method(agentd, 'apply', async (x: { id: string; harness?: string; files: Record<string, string> }) => {
    assert.equal(x.harness, 'codex')
    files = x.files
    return { applied: x.id, change: 'none' as const }
  })
  try {
    await agent.setup({ ctx: ctxFor(model), browser: false, running: true })
  } finally {
    applied.mock.restore()
  }
  return files
}

test('a Codex agent reaches its model through the gateway with its own token, never the provider\'s key', async () => {
  const files = await filesOf('openrouter:openai/gpt-6.2-sol')
  assert.deepEqual(Object.keys(files).sort(), ['AGENTS.md', 'config.toml', 'openhut.json'])
  assert.match(files['config.toml'], /^model = "openai\/gpt-6.2-sol"$/m)
  assert.match(files['config.toml'], /^base_url = "http:\/\/[\d.]+:\d+\/u\/openrouter\/v1"$/m)
  assert.match(files['config.toml'], /^env_key = "OPENHUT_AGENT_TOKEN"$/m)
  assert.match(files['config.toml'], /^wire_api = "responses"$/m)
  const env = JSON.parse(files['openhut.json']).env
  assert.equal(env.OPENHUT_AGENT_TOKEN, 'tok')
  assert.equal(env.API_SERVER_KEY, 'k'.repeat(32))
  assert.match(files['AGENTS.md'], /\/opt\/data\/memories\/MEMORY.md/)
  assert.match((await filesOf('codex:gpt-5.5'))['config.toml'], /^base_url = "http:\/\/[\d.]+:\d+\/u\/codex"$/m)
})

test('a Codex agent on a Claude model is refused with what to do', async () => {
  await assert.rejects(filesOf('claude:opus'), /isn't Claude/)
})
