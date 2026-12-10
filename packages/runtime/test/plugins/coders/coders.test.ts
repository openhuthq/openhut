import { test } from 'node:test'
import assert from 'node:assert/strict'
import { claudeCode } from '../../../src/plugins/claude-code/index.ts'
import { codex } from '../../../src/plugins/codex/index.ts'
import { migrate } from '../../../src/server/platform/db.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { ownTools, readSkill, skillIndex } from '../../../src/core/skills.ts'

const ctxWith = (coders: string[]) => ({
  agent: { id: 'ag_coderstst', name: 'Builder', instructions: '', slots: {} as never, net: 72, code_execution: true, web_browser: false, coders },
  gateway: 'http://gw', token: 'tok', channelKey: '', secrets: [], connections: [],
})

test('a coding agent is offered when off, signed in when on, and the first one is preferred', async () => {
  await migrate()
  await settings.setSeatToken('seat')
  assert.match(claudeCode.agent!(ctxWith([])).instructions ?? '', /off for you.*use_claude_code/)
  assert.equal(codex.agent!(ctxWith([])).instructions, '', 'no ChatGPT plan, so the agent is never told to ask for Codex')
  const on = claudeCode.agent!(ctxWith(['claude', 'codex']))
  assert.match(on.instructions ?? '', /preferred/)
  assert.deepEqual(on.secrets, { ANTHROPIC_BASE_URL: 'http://gw/u/anthropic', ANTHROPIC_AUTH_TOKEN: 'tok', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' })
  assert.doesNotMatch(codex.agent!(ctxWith(['claude', 'codex'])).instructions ?? '', /preferred/)
  const flags = codex.agent!(ctxWith(['codex'])).secrets?.CODEX_FLAGS ?? ''
  assert.match(flags, /-c model_provider=openhut .*-c model_providers\.openhut\.base_url=http:\/\/gw\/u\/codex .*env_key=CODEX_API_KEY/, 'Codex ignores OPENAI_BASE_URL, so its provider comes from flags')
  assert.doesNotMatch(flags, /\s{2}|"/, 'the flags split on spaces in bash')
  assert.equal(claudeCode.skill?.description.includes('Claude Code'), true)
})

test('each coding agent has its own skill, with its ask to turn it on', () => {
  assert.match(skillIndex(), /openhut-claude-code/)
  assert.match(skillIndex(), /openhut-codex/)
  assert.match(readSkill({ name: 'openhut-claude-code' }), /claude_code_run[\s\S]*claude_code_status[\s\S]*use_claude_code/)
  assert.match(readSkill({ name: 'openhut-codex' }), /codex_run[\s\S]*use_codex/)
  assert.doesNotMatch(readSkill({ name: 'openhut-claude-code' }), /tmux/)
  for (const tool of ['use_claude_code', 'use_codex', 'claude_code_run', 'claude_code_status', 'codex_run', 'codex_status']) assert.ok(ownTools().has(tool), tool)
})
