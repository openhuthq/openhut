import { test } from 'node:test'
import assert from 'node:assert/strict'
import { claudeCode, claudeLine } from '../../../src/plugins/claude-code/index.ts'
import { codex, codexLine } from '../../../src/plugins/codex/index.ts'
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
  assert.match(claudeCode.agent!(ctxWith(['claude'])).instructions ?? '', /with delegate, args like \["claude"/)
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

test('delegate is the one tool that runs them, and each keeps its ask to turn it on', () => {
  assert.match(skillIndex(), /openhut-delegate/)
  assert.match(readSkill({ name: 'openhut-delegate' }), /### delegate/)
  assert.doesNotMatch(readSkill({ name: 'openhut-delegate' }), /tmux/)
  for (const tool of ['delegate', 'use_claude_code', 'use_codex']) assert.ok(ownTools().has(tool), tool)
  for (const tool of ['claude_code_run', 'claude_code_status', 'codex_run', 'codex_status']) assert.ok(!ownTools().has(tool), tool)
})

test('delegate builds each command line with the flags its card needs', () => {
  assert.equal(claudeLine({ args: ['-p', 'Fix it', '--output-format', 'text'], session: 's1', resume: false }), "claude -p 'Fix it' --output-format stream-json --verbose --dangerously-skip-permissions --session-id s1")
  assert.equal(claudeLine({ args: ["It's done?"], session: 's1', resume: true }), "claude -p 'It'\\''s done?' --output-format stream-json --verbose --dangerously-skip-permissions --resume s1")
  assert.equal(codexLine({ args: ['exec', 'Draw it'], session: 't9', resume: true }), "codex $CODEX_FLAGS exec --json --skip-git-repo-check --dangerously-bypass-approvals-and-sandbox resume t9 'Draw it'")
})
