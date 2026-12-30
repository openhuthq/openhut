import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createServer } from 'vite'

test('one line under a message, Details where it belongs, and a late answer says what it answers', async () => {
  const root = new URL('../../../../', import.meta.url).pathname
  const vite = await createServer({
    root, configFile: false, resolve: { alias: { '@': root + 'src' } },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'silent',
  })
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
  try {
    const { MessageThread } = await vite.ssrLoadModule('/src/features/threads/components/message-thread.tsx')
    const { client: db } = await vite.ssrLoadModule('/src/db/client.ts')
    const bot = { id: 'ops', name: 'Ops', canEdit: true }
    const plan = { state: 'working', waitingOn: null, steps: [{ text: 'Check the invoices', done: false }], links: [] }
    const task = { id: 'th_1', agentId: 'ops', title: '📊 Invoices', startedBy: 'sam.lee@example.test', status: null, waiting: false, progress: plan }
    const render = (component: unknown, props: object) => renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(component as never, props as never)))
    const words = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')
    const line = (change: object, props: object = {}) => words(render(MessageThread, { bot, message: { id: 'q1', role: 'user', parts: [] }, work: { ...task, ...change }, details: [task], askers: [], turned: false, live: false, other: false, linked: false, children: 'Said', ...props }))
    const label = (props: object) => line({}, { work: undefined, details: [], ...props })
    assert.equal(line({}), '|Said|Details|')
    assert.equal(line({ waiting: true, progress: { ...plan, waitingOn: 'Your approval' } }), '|Said|Waiting for you| · Your approval|Details|')
    assert.equal(line({ progress: { ...plan, state: 'blocked', waitingOn: 'The computer is off' } }), '|Said|Didn’t finish| · The computer is off|Details|')
    assert.equal(line({ status: 'stopped', progress: null }), '|Said|Stopped|Details|')
    assert.equal(line({}, { work: undefined, details: [{ ...task, replies: 2, preview: 'Three are late.' }] }), '|Said|Three are late.|Details|')
    assert.equal(line({ progress: { ...plan, state: 'in_review' } }), '|Said|Details|')
    assert.equal(line({ progress: { ...plan, state: 'done' } }), '|Said|Details|')

    const run = { type: 'data-runs', data: [{ id: 'th_run', coder: 'codex', title: 'Fix the build' }] }
    const reply = (metadata: object) => ({ message: { id: 'a1', role: 'assistant', parts: [run], metadata } })
    assert.match(render(MessageThread, { bot, details: [], askers: [], turned: false, live: false, other: false, linked: false, children: 'Done', ...reply({ answered: 'old' }) }), /href="[^"]*\/bots\/ops\/threads\/th_run"/)
    assert.equal(label({ ...reply({ answered: 'q1' }), details: [task] }), '|Said|Fix the build|Codex|Details|')
    assert.equal(label({ ...reply({ answered: 'q1' }), turned: true }), '|Ops|Said|Fix the build|Codex|')
    assert.equal(label({ ...reply({ answered: 'q1' }), live: true, askers: ['maya.ross@example.test', 'sam.lee@example.test'] }), '|Answer to Maya and Sam|Said|')
    assert.equal(label({ ...reply({ mainWork: 'th_1', by: 'sam.lee@example.test' }), late: task }), '|Invoices · asked by Sam|Said|Fix the build|Codex|')

    const routine = reply({ mainWork: 'ru_rt_1_x', routine: 'rt_1' })
    assert.equal(label(routine), '|Routine|Said|Fix the build|Codex|')
    db.setQueryData(['routines', 'ops'], [{ id: 'rt_1', agentId: 'ops', name: 'Weekly review', cron: '0 9 * * 1' }])
    assert.equal(label(routine), '|Weekly review · Mondays at 9:00 AM|Said|Fix the build|Codex|')
    db.clear()

    const { BotReply } = await vite.ssrLoadModule('/src/features/threads/components/messages.tsx')
    const call = (id: string, status = 'done') => ({ id, tool: 'terminal', app: null, kind: 'other', label: `Step ${id}`, past: `Step ${id}`, ms: 0, status })
    const steps = (...calls: object[]) => ({ type: 'data-work', id: 'work', data: { calls, ms: 0 } })
    const say = { type: 'text', text: 'Found it.' }
    const step = { type: 'data-step', data: { after: 'a' } }
    const states: Record<string, object[]> = {
      thinking: [], 'one step': [steps(call('a', 'running'))], 'two at once': [steps(call('a', 'running'), call('b', 'running'))],
      'a step after words': [steps(call('a'), call('b', 'running')), say, step], writing: [steps(call('a')), say],
    }
    for (const [state, parts] of Object.entries(states)) for (const inTask of [false, true]) {
      const moving = render(BotReply, { bot, inTask, live: true, message: { id: 'r1', role: 'assistant', parts } }).match(/shimmer/g)?.length ?? 0
      assert.equal(moving, 1, `${state}${inTask ? ' in a task' : ''}: the status line is there, and nothing else moves`)
    }
    const shown = words(render(BotReply, { bot, live: true, message: { id: 'r1', role: 'assistant', parts: states['a step after words'] } }))
    assert.ok(shown.indexOf('Step a') < shown.indexOf('Found it.') && shown.indexOf('Found it.') < shown.indexOf('Step b'), shown)

    const { WorkingOn } = await vite.ssrLoadModule('/src/features/threads/components/thread-head.tsx')
    assert.equal(render(WorkingOn, { bot, work: { count: 0, items: [] } }), '')
    assert.equal(words(render(WorkingOn, { bot, work: { count: 2, label: 'Working on 2', items: [] } })), '|Working on 2|')
  } finally {
    client.clear()
    await vite.close()
  }
})
