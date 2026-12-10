import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SOUL } from '@openhut/common/agents/soul.ts'
import { thinkingOf } from '../../src/loop/index.ts'
import { BY_HAND, verbose } from '../../src/loop/library.ts'
import { base } from '../../src/plugins/base/index.ts'

const slots = (provider: string) => ({ primary: { provider, model: 'm', contextLength: null } }) as never

test('Claude and ChatGPT models think at the agent\'s effort, Medium by default; API-key models don\'t', () => {
  assert.equal(thinkingOf({ slots: slots('claude'), effort: 'high' }), 'high')
  assert.equal(thinkingOf({ slots: slots('codex') }), 'medium')
  assert.equal(thinkingOf({ slots: slots('codex'), effort: 'nonsense' }), 'medium')
  assert.equal(thinkingOf({ slots: slots('openrouter'), effort: 'high' }), 'off')
})

test('Codex replies at medium verbosity, after pi\'s own payload hook', async () => {
  const body = await verbose(async (payload) => ({ ...payload as object, seen: true }))({ text: { format: 'x' } }, {} as never)
  assert.deepEqual(body, { text: { format: 'x', verbosity: 'medium' }, seen: true })
})

test('the soul opens the prompt, and an empty soul is the default one', () => {
  const prompt = (soul: string) => base.agent!({ agent: { soul } } as never).instructions ?? ''
  assert.ok(prompt('## Me\nterse.').startsWith('## Me\nterse.'))
  assert.ok(prompt('').startsWith(DEFAULT_SOUL))
})

test('the terminal refuses to start a coding agent by hand, so its card always shows', () => {
  for (const command of ['claude -p "fix it"', 'tmux new -d -s cc "bash -lc \'~/.local/bin/claude -p --verbose x\'"', 'cd ~/app && claude --verbose -p go', 'codex $CODEX_FLAGS exec --json go']) assert.ok(BY_HAND.test(command), command)
  for (const command of ['npm i -g @anthropic-ai/claude-code', 'claude --version', 'claude --version; git log -p', 'pgrep -af claude', 'git log -p']) assert.ok(!BY_HAND.test(command), command)
})
