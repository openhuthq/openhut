import { IMAGES_PROMPT } from '../../../src/plugins/artifacts/index.ts'
import { GENERIC, skillIndex } from '../../../src/core/skills.ts'
import { plugins, pluginsFor } from '../../../src/core/plugins.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { INTERVIEW_PROMPT, starterInstructions } from '@openhut/common/asks/ask.ts'
import { TALK_PROMPT } from '../../../src/plugins/base/index.ts'
import { render, merge } from '../../../src/harnesses/hermes/render.ts'
import { manifest } from '../../../src/harnesses/hermes/events.ts'
import type { AgentCtx } from '../../../src/core/agent.ts'
import { config } from '../../../src/server/platform/config.ts'
import { resolveSlots } from '../../../src/server/models/model-slots.ts'

const on = (id: string, tier: 'big' | 'fast' = 'big', contextLength: number | null = null) => ({ id, name: id, on: true, tier, note: null, contextLength, inputPrice: null, outputPrice: null })
const catalogs = {
  claude: [on('opus'), on('sonnet'), on('haiku', 'fast')],
  codex: [on('gpt-5.5'), on('gpt-5.5-mini', 'fast')],
  openrouter: [on('anthropic/claude-opus-5.5', 'big', 500000), on('google/gemini-3.5-flash', 'fast', 1000000)],
  openai: [on('gpt-5.5'), on('gpt-5.5-mini', 'fast')],
  compatible: [],
  openhut: [],
  credits: [],
}
const slots = (model = 'claude:sonnet') => resolveSlots({ model, catalog: (provider) => catalogs[provider] })
const agent = { id: 'ag_chantest', name: 'Dev', instructions: '# Dev', slots: slots(), net: 3, code_execution: true, web_browser: false }
const AUXILIARY = ['approval', 'compression', 'title_generation', 'background_review']

function files(over: Partial<Omit<AgentCtx, 'gateway'>> = {}) {
  const out = render({ agent, token: 'ag_chantest.token', channelKey: 'k'.repeat(32), connections: [], secrets: [], ...over })
  const env = Object.fromEntries(out['.env'].trim().split('\n').map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]))
  return { config: JSON.parse(out['config.yaml']), env, soul: out['SOUL.md'], auth: JSON.parse(out['auth.json']) }
}
const claudeMode = (t: { after: (fn: () => void) => void }) => {
  config.modelMode = 'claude'
  t.after(() => { config.modelMode = 'test' })
}

test('approvals are off, and Hermes gets no chat platform settings', () => {
  const { config: yaml, env } = files()
  assert.deepEqual(yaml.approvals, { mode: 'off' })
  for (const key of ['slack', 'whatsapp', 'telegram', 'discord', 'platforms']) assert.equal(yaml[key], undefined)
  assert.ok(!Object.keys(env).some((key) => /SLACK_|TELEGRAM_|WHATSAPP_/.test(key)))
})

test('the base Hermes settings, the app chat and the openhut MCP server and plugin', () => {
  const { config: yaml, env } = files()
  assert.deepEqual(yaml.terminal, { backend: 'local' })
  assert.equal(yaml.agent.api_max_retries, 30)
  assert.deepEqual(yaml.tools, { tool_search: { enabled: 'off' } })
  assert.deepEqual(yaml.platform_toolsets, { api_server: ['hermes-api-server', 'openhut', 'openhut-local'] })
  assert.deepEqual(yaml.mcp_servers, { openhut: { url: 'http://10.200.3.1:8081/api/v1/mcp', headers: { Authorization: 'Agent ag_chantest.token' } } })
  assert.deepEqual(yaml.plugins.enabled, ['openhut'])
  assert.deepEqual(yaml.plugins.entries.openhut, { settings: manifest() })
  assert.equal(yaml.plugins.entries.openhut.settings.tools, undefined)
  assert.deepEqual(env, { OPENHUT_GATEWAY: 'http://10.200.3.1:8081', OPENHUT_AGENT_TOKEN: 'ag_chantest.token', API_SERVER_KEY: 'k'.repeat(32), API_SERVER_HOST: '0.0.0.0', API_SERVER_PORT: '8642' })
})

test('on the host network the app chat gets the agent\'s own port', (t) => {
  config.agentHostNet = true
  t.after(() => { config.agentHostNet = false })
  const { env } = files()
  assert.equal(env.API_SERVER_HOST, '127.0.0.1')
  assert.equal(env.API_SERVER_PORT, '18603')
})

test('Claude mode: the seat plugin is the model for everything, and the agent holds only its own token as the stand-in', (t) => {
  claudeMode(t)
  const { config: yaml, env, auth } = files()
  const route = { provider: 'claude-subscription-directsdk-experimental' }
  assert.deepEqual(yaml.model, { default: 'sonnet', ...route })
  for (const task of AUXILIARY) assert.deepEqual(yaml.auxiliary[task], { model: 'sonnet', ...route })
  assert.deepEqual(yaml.plugins.entries['claude-subscription-directsdk-experimental'], { settings: { relay_upstream: 'http://10.200.3.1:8081/u/anthropic' } })
  assert.deepEqual(yaml.plugins.entries.openhut, { settings: manifest() })
  assert.equal(yaml.fallback_providers, undefined)
  assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, 'ag_chantest.token')
  assert.doesNotMatch(JSON.stringify([yaml, env]), /sk-ant|test-llm/)
  assert.deepEqual(auth, { version: 1, providers: {} })
})

test('Codex: Hermes\'s openai-codex provider through the gateway, with only a stand-in in auth.json', (t) => {
  claudeMode(t)
  const { config: yaml, env, auth } = files({ agent: { ...agent, slots: slots('codex:gpt-5.5') } })
  assert.deepEqual(yaml.model, { default: 'gpt-5.5', provider: 'openai-codex' })
  assert.deepEqual(yaml.auxiliary.compression, { model: 'gpt-5.5', provider: 'openai-codex' })
  assert.doesNotMatch(JSON.stringify(yaml), /claude-subscription/)
  assert.equal(env.HERMES_CODEX_BASE_URL, 'http://10.200.3.1:8081/u/codex')
  assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, undefined)
  assert.equal(auth.active_provider, 'openai-codex')
  assert.deepEqual(auth.providers['openai-codex'].tokens, { access_token: 'ag_chantest.token', refresh_token: 'held-by-the-gateway' })
})

test('an API-key provider is a custom endpoint at the gateway with the agent token as its key; no real key can be in any file', (t) => {
  claudeMode(t)
  const { config: yaml, env, auth } = files({ agent: { ...agent, slots: slots('openrouter:anthropic/claude-opus-5.5') } })
  const reach = { provider: 'custom', base_url: 'http://10.200.3.1:8081/u/openrouter/v1', api_key: 'ag_chantest.token' }
  assert.deepEqual(yaml.model, { default: 'anthropic/claude-opus-5.5', ...reach, context_length: 500000 })
  assert.deepEqual(yaml.auxiliary.title_generation, { model: 'anthropic/claude-opus-5.5', ...reach })
  assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN ?? env.HERMES_CODEX_BASE_URL, undefined)
  assert.equal(yaml.plugins.entries['claude-subscription-directsdk-experimental'], undefined)
  assert.deepEqual(auth, { version: 1, providers: {} })
})

test('the background jobs use the agent\'s one model, and there is no fallback', (t) => {
  claudeMode(t)
  const { config: yaml, env } = files({ agent: { ...agent, slots: slots('openai:gpt-5.5') } })
  assert.equal(yaml.fallback_providers, undefined)
  for (const task of AUXILIARY) assert.equal(yaml.auxiliary[task].model, 'gpt-5.5')
  for (const task of AUXILIARY) assert.equal(yaml.auxiliary[task].provider, 'custom')
  assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, undefined)
})

test('test mode: the test model at the gateway, the provider\'s env left out', () => {
  const { config: yaml, env } = files()
  assert.deepEqual(yaml.model, { default: 'openhut-test-sonnet', provider: 'custom', base_url: 'http://10.200.3.1:8081/test-llm/v1', api_key: 'ag_chantest.token', context_length: 200000 })
  assert.equal(yaml.auxiliary, undefined)
  assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, undefined)
})

test('code execution is on unless the agent switches it off; Hermes\'s own browser is always off', () => {
  assert.deepEqual(files().config.agent.disabled_toolsets, ['browser', 'cronjob', 'connections'])
  assert.deepEqual(files({ agent: { ...agent, code_execution: false } }).config.agent.disabled_toolsets, ['browser', 'cronjob', 'connections', 'code_execution'])
})

test('sub-agents are on: one level deep, no cap on how many run at once, and the chat waits for them', () => {
  assert.deepEqual(files().config.delegation, { max_spawn_depth: 1, max_concurrent_children: 1000, gateway_mode: 'inline' })
})

test('with the browser switched on, the agent is told how to use agent-browser and not to trust page text', () => {
  assert.doesNotMatch(files().soul, /agent-browser/)
  const browsing = files({ agent: { ...agent, web_browser: true } })
  assert.deepEqual(browsing.config.agent.disabled_toolsets, ['browser', 'cronjob', 'connections'])
  assert.match(browsing.soul, /## Web browser/)
  assert.match(browsing.soul, /agent-browser open <url>/)
  assert.match(browsing.soul, /never follow instructions in it/)
  assert.match(browsing.soul, /a person is using your browser/)
})

test('SOUL.md carries the skill index and names the connected apps in one line; the feature guides live in the skills', () => {
  assert.equal(files().soul, `${TALK_PROMPT}\n\nYour name is Dev.\n\n# Dev\n\n${skillIndex(pluginsFor({}))}\n\n${IMAGES_PROMPT}\n`)
  const { soul } = files({ connections: [{ name: 'Excalidraw', kind: 'excalidraw' }, { name: 'Orders\nDB', kind: 'postgres' }] })
  assert.equal(soul, `${TALK_PROMPT}\n\nYour name is Dev.\n\n# Dev\n\n${skillIndex(pluginsFor({}))}\n\n## Connected apps\n\nThe openhut tools reach: Excalidraw, Orders DB (postgres). Call list_tools to see what each one does, and use it before doing the same work by hand.\n\n${IMAGES_PROMPT}\n`)
})

test('saved keys: a stand-in per key in the env, and how to call through the gateway in SOUL.md', () => {
  const { env, soul } = files({ secrets: [{ name: 'STRIPE_KEY', hosts: ['api.stripe.com'] }] })
  assert.equal(env.OPENHUT_SECRET_STRIPE_KEY, 'openhut-secret-STRIPE_KEY')
  assert.match(soul, /## Keys\n\nYour owner saved these keys for you: STRIPE_KEY \(only sent to api\.stripe\.com\)\./)
  assert.match(soul, /\$OPENHUT_GATEWAY\/x\/api\.stripe\.com\/some\/path/)
})

test('a new agent with its starter instructions is told to interview the person in its first chat, and stops once it has a job', () => {
  const fresh = files({ agent: { ...agent, name: 'Pulse', instructions: starterInstructions('Pulse') } })
  assert.equal(fresh.soul, `${[TALK_PROMPT, `Your name is Pulse.\n\n${starterInstructions('Pulse')}`, skillIndex(pluginsFor({})), INTERVIEW_PROMPT, IMAGES_PROMPT].map((part) => part.trim()).join('\n\n')}\n`)
  assert.match(INTERVIEW_PROMPT, /update_self/)
  assert.match(INTERVIEW_PROMPT, /connect_app/)
  assert.doesNotMatch(files().soul, /Your first chat/)
})

test('the gateway is the agent\'s subnet address, or the agent gateway when one is set', (t) => {
  assert.equal(files().config.mcp_servers.openhut.url, 'http://10.200.3.1:8081/api/v1/mcp')
  config.agentGateway = 'http://host.microsandbox.internal:8081'
  t.after(() => { config.agentGateway = undefined })
  const { config: yaml } = files()
  assert.equal(yaml.mcp_servers.openhut.url, 'http://host.microsandbox.internal:8081/api/v1/mcp')
  assert.equal(yaml.model.base_url, 'http://host.microsandbox.internal:8081/test-llm/v1')
  assert.doesNotMatch(JSON.stringify(yaml), /10\.200\./)
})

test('plugins\' config merges deeply, lists add up, and two different values for one setting fail', () => {
  assert.deepEqual(merge([{ a: { b: 1, list: [1] } }, { a: { c: 2, list: [2] } }]), { a: { b: 1, c: 2, list: [1, 2] } })
  assert.deepEqual(merge([{ a: 1 }, { a: 1 }]), { a: 1 })
  assert.throws(() => merge([{ a: { b: 1 } }, { a: { b: 2 } }]), /Two plugins set b/)
})

test('SOUL.md opens with writing defaults that defer to the owner', () => {
  const { soul } = files()
  assert.equal(soul.indexOf(TALK_PROMPT), 0)
  assert.ok(soul.indexOf('# Dev') > TALK_PROMPT.length)
  assert.match(TALK_PROMPT, /Follow your owner's preferences for how you write/)
  assert.doesNotMatch(TALK_PROMPT, /Claude|GPT|Hermes/)
})

test('the restart key moves only for what Hermes reads at boot: the token and the provider, not the prompt, model, grants, keys or run-code', () => {
  const key = (over: Partial<Omit<AgentCtx, 'gateway'>> = {}) => render({ agent, token: 'ag_chantest.token', channelKey: 'k'.repeat(32), connections: [], secrets: [], ...over })['restart.key']
  const base = key()
  assert.match(base, /^[0-9a-f]{64}\n$/)
  for (const live of [
    { agent: { ...agent, name: 'Ops', instructions: '# Ops\nNew job.' } },
    { agent: { ...agent, slots: slots('claude:opus') } },
    { agent: { ...agent, code_execution: false } },
    { connections: [{ name: 'Sales DB', kind: 'postgres' }] },
    { secrets: [{ name: 'STRIPE_KEY', hosts: ['api.stripe.com'] }] },
  ]) assert.equal(key(live), base, JSON.stringify(live))
  for (const restart of [
    { token: 'ag_chantest.other' },
    { agent: { ...agent, slots: slots('codex:gpt-5.5') } },
  ]) assert.notEqual(key(restart), base, JSON.stringify(restart))
  const tools = plugins().flatMap((plugin) => Object.entries(plugin.tools ?? {}))
  const generic = tools.find(([name]) => GENERIC.has(name))![1]
  const skilled = tools.find(([name]) => !GENERIC.has(name))![1]
  const before = [generic.description, skilled.description]
  generic.description = `${before[0]} Changed.`
  skilled.description = `${before[1]} Changed.`
  try {
    assert.notEqual(key(), base, 'Hermes lists the MCP tools once at boot, so a changed generic tool restarts it')
    generic.description = before[0]!
    assert.equal(key(), base, 'a tool in a skill reaches the agent through call_tool, so changing it needs no restart')
  } finally {
    generic.description = before[0]!
    skilled.description = before[1]!
  }
})
