import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CheckReport } from '@openhut/common/threads/delegation.ts'
import { fakeLoop } from '../../helpers/fake-loop.ts'
import { inbox } from '../../../src/plugins/inbox/inbox.ts'
import { delegate } from '../../../src/plugins/delegate/index.ts'
import { delegations } from '../../../src/plugins/delegations/service.ts'
import { github } from '../../../src/plugins/github/broker.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { addPeople } from '../../server/people.ts'

const tool = delegate.tools.delegate
const botId = 'ag_checks01'
const bot = { id: botId } as Parameters<typeof tool.run>[1]['bot']
const call = (input: Parameters<typeof tool.run>[0]) => tool.run(input, { bot, origin: {} }).then(String)
const repo = 'openhuthq/openhut'
const sha = '1234567890abcdef'.repeat(2) + 'abcd1234'
const target = { to: 'strix', repo, sha }
const run = { id: 12, name: 'Strix / CI', app: { slug: 'github-actions' }, head_sha: sha, status: 'completed', conclusion: 'failure' }

await migrate()
await addPeople({ id: 'usr_checks01', email: 'checks@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: botId, name: 'Checks', owner_id: 'usr_checks01', instructions: '#', model: 'sonnet', net: 97, channel_key: seal('k'.repeat(48)), coders: ['codex', 'claude'] }).execute()

test('Codex and Claude still use their normal working directory and flags', async t => {
  t.mock.method(threadService, 'threadFor', async () => 'th_checks01')
  const started = t.mock.method(delegations, 'run', async () => 'started')
  for (const to of ['codex', 'claude']) {
    const work = { title: 'Check docs', brief: 'Read the docs', cwd: '~/openhut' }
    assert.match(await call({ to, ...work, args: [to, '--model', 'test'], fresh: true }), /^started/)
    const { onStart, ...given } = started.mock.calls.at(-1)?.arguments[0] as { onStart?: unknown }
    assert.equal(typeof onStart, 'function', 'the reply shows the run as soon as it starts')
    assert.deepEqual(given, { ...work, botId, parentId: 'th_checks01', coder: to, flags: ['--model', 'test'], privateDraft: undefined })
  }
})

test('checks require GitHub access and use the bot’s existing approval rule', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => assert.fail('no request expected'))
  await assert.rejects(call(target), /No GitHub connection/)
  await db.insertInto('connection').values({ id: 'cn_checks01', kind: 'github', name: 'GitHub', owner_id: 'usr_checks01', config: seal(JSON.stringify({ installationId: 5 })), created_at: new Date() }).execute()
  await db.insertInto('connection_access').values({ id: 'gr_checks01', connection_id: 'cn_checks01', agent_id: botId, created_at: new Date() }).execute()
  await db.insertInto('tool_rule').values({ agent_id: botId, connection_id: 'cn_checks01', tool: 'git_read', state: 'ask', changed_by: 'usr_checks01' }).execute()
  await assert.rejects(call(target), /github_git_read/)
  assert.equal(request.mock.callCount(), 0)
})

test('lookups reject ambiguous run controls and unsafe commit paths before getting credentials', async t => {
  t.mock.method(github, 'gitToken', async () => assert.fail('unexpected token'))
  t.mock.method(delegations, 'stop', async () => assert.fail('unexpected stop'))
  for (const extra of [{ id: 'th_other', stop: true }, { brief: 'run', title: 'run' }, { cwd: '~' }, { args: ['--help'] }, { sha: 'HEAD' }, { repo: 'foo/..' }, { repo: 'a/b?x' }, { repo: '' }]) {
    assert.match(await call({ ...target, ...extra }), /OWNER\/REPO/)
  }
})

test('lookups return only matching checks for the exact SHA, with publisher and canonical links', async t => {
  t.mock.method(github, 'gitToken', async (input: unknown) => {
    assert.deepEqual(input, { botId, repo })
    return 'test-token'
  })
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, `https://api.github.com/repos/${repo}/commits/${sha}/check-runs?filter=latest&per_page=100&page=1`)
    assert.equal(init.method ?? 'GET', 'GET')
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer test-token')
    const check_runs = [
      { ...run, output: { summary: 'untrusted text' }, details_url: 'https://example.org' },
      { ...run, id: 13, name: 'StrixExtra' },
      { ...run, id: 14, head_sha: 'f'.repeat(40) },
      { ...run, id: 15, name: 'Review', app: { slug: 'decepticon' }, status: 'in_progress', conclusion: null },
    ]
    return Response.json({ total_count: check_runs.length, check_runs })
  })
  const strix = await call({ ...target, to: ' Strix ' })
  assert.match(strix, /https:\/\/github.com\/openhuthq\/openhut\/runs\/12\) · github-actions · failure/)
  assert.doesNotMatch(strix, /#1[345]|example.org|untrusted|test-token/)
  const decepticon = await call({ ...target, to: 'decepticon' })
  assert.match(decepticon, /#15.*decepticon · in progress/)
  assert.doesNotMatch(decepticon, /failure/)
})

test('a later page can contain the only match, and skipped stays skipped', async t => {
  t.mock.method(github, 'gitToken', async () => 'fake')
  t.mock.method(globalThis, 'fetch', async (url: string) => Response.json({
    total_count: 101,
    check_runs: url.endsWith('page=1') ? Array(100).fill({ ...run, name: 'Build' }) : [{ ...run, name: 'STRIX', conclusion: 'skipped' }],
  }))
  assert.match(await call(target), /· skipped/)
})

test('missing and inaccessible checks never report success', async t => {
  t.mock.method(github, 'gitToken', async () => 'fake')
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({ total_count: 0, check_runs: [] }))
  assert.match(await call(target), /status is unknown/)
  request.mock.mockImplementation(async () => new Response('sensitive', { status: 403 }))
  await assert.rejects(call(target), { message: `GitHub answered 403 while reading checks for ${repo}@${sha}. Check the commit and the bot's GitHub access.` })
})

test('large check lists are bounded and clearly reported as partial', async t => {
  t.mock.method(github, 'gitToken', async () => 'fake')
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({
    total_count: 800,
    check_runs: Array.from({ length: 100 }, (_, index) => ({ ...run, id: index + 1 })),
  }))
  const many = await call(target)
  assert.match(many, /Partial results/)
  assert.equal(many.match(/Check #/g)?.length, 20)
  assert.equal(request.mock.callCount(), 1)
  const other = await call({ ...target, to: 'decepticon' })
  assert.match(other, /status is unknown[\s\S]*Partial results/)
  assert.equal(request.mock.callCount(), 6)
})

test('the reply saves one card per lookup, including empty results, only on the originating turn', async t => {
  t.mock.method(github, 'gitToken', async () => 'test')
  t.mock.method(globalThis, 'fetch', async () => Response.json({ total_count: 1, check_runs: [run] }))
  const loop = fakeLoop(async ({ session, text }) => {
    if (text.endsWith('Check both')) {
      const origin = { platform: 'api_server', chat_id: session }
      for (const to of ['strix', 'decepticon', 'strix']) await tool.run({ ...target, to }, { bot, origin })
    }
    return 'Here are the results.'
  })
  t.after(() => loop.mock.restore())
  const send = async (text: string) => {
    await inbox.receive({ botId, where: botId, said: [{ author: 'checks@example.com', ref: text, at: new Date(), text }] })
    const reply = (await threadService.get({ id: botId })).messages.at(-1)!
    assert.equal(reply.role, 'assistant')
    return reply.parts.find(part => part.type === 'data-checks')?.data
  }
  const cards = await send('Check both')
  assert.ok(Array.isArray(cards))
  assert.deepEqual(cards.map(card => {
    const { name, repo, sha, runs } = CheckReport.parse(card)
    return { name, repo, sha, runs }
  }), [
    { name: 'Strix', repo, sha, runs: [{ id: 12, publisher: 'github-actions', state: 'failure' }] },
    { name: 'Decepticon', repo, sha, runs: [] },
  ])
  assert.equal(await send('Thanks'), undefined)
})
