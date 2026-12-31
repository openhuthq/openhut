import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createServer } from 'vite'

test('one line under a message, a job opens in place where it belongs, and a late answer says what it answers', async () => {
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
    assert.equal(line({}), '|Said|Worked on Invoices|')
    assert.equal(line({ waiting: true, progress: { ...plan, waitingOn: 'Your approval' } }), '|Said|Waiting for you| · Your approval|Worked on Invoices|')
    assert.equal(line({ progress: { ...plan, state: 'blocked', waitingOn: 'The computer is off' } }), '|Said|Didn’t finish| · The computer is off|Worked on Invoices|')
    assert.equal(line({ status: 'stopped', progress: null }), '|Said|Stopped|Worked on Invoices|')
    assert.equal(line({}, { work: undefined, details: [{ ...task, replies: 2, preview: 'Three are late.' }] }), '|Said|Three are late.|Worked on Invoices|')
    assert.equal(line({ progress: { ...plan, state: 'in_review' } }), '|Said|Worked on Invoices|')
    assert.equal(line({ progress: { ...plan, state: 'done' } }), '|Said|Worked on Invoices|')
    assert.equal(line({}, { work: undefined, details: [{ ...task, activeWork: true }] }), '|Said|Working on Invoices|')

    const run = { type: 'data-runs', data: [{ id: 'th_run', coder: 'codex', title: 'Fix the build' }] }
    const reply = (metadata: object) => ({ message: { id: 'a1', role: 'assistant', parts: [run], metadata } })
    assert.match(render(MessageThread, { bot, details: [], askers: [], turned: false, live: false, other: false, linked: false, children: 'Done', ...reply({ answered: 'old' }) }), /href="[^"]*\/bots\/ops\/threads\/th_run"/)
    assert.equal(label({ ...reply({ answered: 'q1' }), details: [task] }), '|Said|Fix the build|Codex|Worked on Invoices|')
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
    const steps = (...calls: object[]) => ({ type: 'data-work', id: 'work', data: { calls, ms: 65_000 } })
    const text = (words: string) => ({ type: 'text', text: words })
    const step = { type: 'data-step', data: { after: 'a' } }
    const thought = { type: 'reasoning', text: '**Reading the logs**', state: 'streaming' }
    const reply1 = (parts: object[], props: object = {}) => render(BotReply, { bot, message: { id: 'r1', role: 'assistant', parts, metadata: (props as { metadata?: object }).metadata }, ...props })
    const states: Record<string, [string, object[]]> = {
      thinking: ['Thinking', []],
      'a thought': ['Reading the logs|Thinking', [thought]],
      'one step': ['Step a', [steps(call('a', 'running'))]],
      'two at once': ['Step b', [steps(call('a', 'running'), call('b', 'running'))]],
      'between two steps': ['Step a', [steps(call('a'))]],
      'after a step that failed': ['Thinking', [steps(call('a', 'failed'))]],
      'a step after words': ['Step a|Found it.|Step b', [steps(call('a'), call('b', 'running')), text('Found it.'), step]],
      'words that ended': ['Step a|Found it.|Thinking', [steps(call('a')), text('Found it.'), step]],
      'blank lines before the first words': ['Step a', [steps(call('a')), text('\n\n')]],
    }
    for (const [state, [shown, parts]] of Object.entries(states)) {
      const html = reply1(parts, { live: true })
      assert.equal(html.match(/shimmer/g)?.length, 1, `${state}: one row moves`)
      assert.equal(words(html), `|Working for 0s|${shown}|`, state)
    }
    const writing = reply1([steps(call('a')), text('Found it.')], { live: true })
    assert.doesNotMatch(writing, /shimmer/, 'the words are the progress')
    assert.equal(words(writing), '|Working for 0s|Step a|Found it.|')

    assert.equal(words(reply1([steps(call('a')), text('Found it.')], { live: true, step: 'Starting computer…' })), '|Working for 0s|Step a|Found it.|', 'words being written win over a computer that is still starting')

    const done = [text('I’ll look at the logs.'), { ...step, data: {} }, steps(call('a'), call('b')), text('Now the fix.'), { ...step, data: { after: 'b' } }, text('It works.')]
    assert.equal(words(reply1(done)), '|Worked for 1m 5s|It works.|', 'all it did folds above the answer')
    assert.match(words(reply1(done, { last: true, metadata: { stopped: true } })), /Worked for 1m 5s\|I’ll look at the logs\.\|Step a and step b\|Now the fix\.\|It works\./, 'a stopped reply stays open')
    assert.equal(words(reply1([text('Hello.')])), '|Hello.|', 'nothing to fold')
    const stopping = words(reply1([steps(call('a'), call('b', 'running')), text('Found it.'), step], { last: true, metadata: { stopped: true, stoppedBy: 'sam' } }))
    assert.match(stopping, /Step a\|Found it\.\|Step b/, 'Stop leaves the steps in place')
    assert.match(stopping, /sam stopped this reply/)
    assert.doesNotMatch(stopping, /before it finished/)
    const cut = { ...steps(call('a')), data: { calls: [call('a')], ms: 0, error: 'Stopped.' } }
    assert.match(words(reply1([cut, text('Looking.')], { last: true, metadata: { coder: 'claude', stoppedBy: 'sam' } })), /Step a\|Looking\./, 'and so does a stopped Claude Code run')
    assert.equal(words(reply1([steps(call('a')), text('First part.')], { metadata: { cut: true, unfolded: true } })), '|Step a|First part.|', 'the part above a message sent meanwhile stays open while the rest goes on')
    const failed = { ...call('b', 'failed'), error: 'No such file' }
    assert.match(words(reply1([steps(call('a'), failed), text('Partly done.')], { last: true, metadata: { stopped: true } })), /Step a\|1 failed/, 'a step that failed shows on its group')
    assert.equal(words(reply1([steps(call('a'), failed), text('Partly done.')])), '|Worked for 1m 5s| · 1 failed|Partly done.|', 'and on the closed fold')
    assert.match(words(reply1([steps(call('a')), text('It broke.')], { last: true, failure: 'It broke.' })), /Step a/, 'a failed reply stays open')
    const blocked = { ...call('b', 'blocked'), connectionId: 'cn_1' }
    assert.match(words(reply1([steps(call('a'), blocked), text('I can’t.')])), /Blocked · Set to Never/, 'what needs the person never folds')

    const { WorkingOn } = await vite.ssrLoadModule('/src/features/threads/components/thread-head.tsx')
    assert.equal(render(WorkingOn, { bot, work: { count: 0, items: [] } }), '')
    assert.equal(words(render(WorkingOn, { bot, work: { count: 2, label: 'Working on 2', items: [] } })), '|Working on 2|')
  } finally {
    client.clear()
    await vite.close()
  }
})
