import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { claude } from '../../../src/plugins/coders/claude.ts'
import { codex } from '../../../src/plugins/coders/codex.ts'

test('Claude Code and Codex get the bot\'s apps for their own thread, with the token only in the environment', async () => {
  const run = promisify(execFile)
  const argsOf = async (line: string) => (await run('sh', ['-c', `${line.split(' ')[0]}() { printf '%s\\n' "$@"; }; ${line}`], { env: { ...process.env, CODEX_FLAGS: '', OPENHUT_GATEWAY: 'http://gw', OPENHUT_AGENT_TOKEN: 'secret-token' } })).stdout.split('\n')
  const claudeArgs = await argsOf(claude.line({ args: ['Fix it'], session: 's1', resume: true, threadId: 'th_1' }))
  assert.equal(claudeArgs[claudeArgs.indexOf('--allowedTools') + 1], 'TodoWrite', 'every model keeps the to-do list the Plan card is drawn from')
  assert.equal(claude.env({ gateway: 'http://gw', token: 't' }).CLAUDE_CODE_ENABLE_TASKS, '0')
  assert.deepEqual(JSON.parse(claudeArgs[claudeArgs.indexOf('--mcp-config') + 1]!), { mcpServers: { openhut: { type: 'http', alwaysLoad: true, url: '${OPENHUT_GATEWAY}/mcp/th_1', headers: { Authorization: 'Agent ${OPENHUT_AGENT_TOKEN}' } } } })
  const codexArgs = await argsOf(codex.line({ args: ['Fix it'], session: '', resume: false, threadId: 'th_1' }))
  assert.ok(codexArgs.includes('mcp_servers.openhut.url=http://gw/mcp/th_1'))
  assert.ok(codexArgs.includes('mcp_servers.openhut.bearer_token_env_var=OPENHUT_AGENT_TOKEN'))
  assert.match(codex.env({ gateway: 'http://gw', token: 'tok' }).CODEX_FLAGS!, /-c model_providers\.openhut\.http_headers\.x-openai-actor-authorization=openhut/)
  assert.ok(![...claudeArgs, ...codexArgs].some((arg) => arg.includes('secret-token')))
})
