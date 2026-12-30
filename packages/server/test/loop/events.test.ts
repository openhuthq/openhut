import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eventsOf, reasonOf, submit, unstick } from '../../src/loop/index.ts'
import { STOPPED_TO_ASK, TOO_LONG } from '../../src/loop/library.ts'
import { modelFailure } from '../../src/server/threads/relay.ts'
import { settings } from '../../src/server/platform/settings.ts'
import { seatLimits } from '../../src/server/admin/seat-limits.ts'

test('a streamed reply becomes deltas, tool calls and finished tools, each once', () => {
  const seen = new Set<number>()
  const shown = { text: 0, thinking: 0 }
  const tools = new Map<string, string>()
  const step = (live: object, entries: object[] = []) => eventsOf({ live: live as never, entries: entries as never, seen, shown, tools })

  assert.deepEqual(step({ generation: { attempt: 1, message: { content: [{ type: 'text', text: 'Hel' }] } } }), [{ type: 'text', delta: 'Hel' }])
  assert.deepEqual(step({ generation: { attempt: 1, message: { content: [{ type: 'text', text: 'Hello' }] } } }), [{ type: 'text', delta: 'lo' }])
  const call = { type: 'toolCall', id: 'c1', name: 'terminal', arguments: { command: 'ls', description: 'List files' } }
  assert.deepEqual(step({ tools: [{ callId: 'c1', name: 'terminal', status: 'pending' }] }, [{ id: 5, kind: 'pi.assistant', model: [{ content: [{ type: 'text', text: 'Hello.' }, call] }] }]), [
    { type: 'text', delta: '.' },
    { type: 'tool', progress: { tool: 'terminal', toolCallId: 'c1', status: 'pending', label: 'ls', description: 'List files' } },
    { type: 'tool', progress: { tool: 'terminal', toolCallId: 'c1', status: 'in_progress' } },
  ])
  assert.deepEqual(step({ tools: [{ callId: 'c1', name: 'terminal', status: 'running' }] }), [])
  assert.deepEqual(step({ tools: [{ callId: 'c1', name: 'terminal', status: 'done' }] }), [{ type: 'tool', progress: { tool: 'terminal', toolCallId: 'c1', status: 'completed' } }])
  assert.deepEqual(step({ generation: { attempt: 1, message: { content: [{ type: 'text', text: 'Done' }] } } }), [{ type: 'text', delta: 'Done' }])
  assert.deepEqual(step({}, [{ id: 5, kind: 'pi.assistant', model: [] }]), [])
})

test('an answer the model writes again after its connection broke starts over', () => {
  const state = { seen: new Set<number>(), shown: { text: 0, thinking: 0 }, tools: new Map<string, string>() }
  const at = (generation: object | undefined, entries: object[] = []) => eventsOf({ ...state, live: { generation } as never, entries: entries as never })
  const said = (text: string) => ({ message: { content: [{ type: 'text', text }] } })
  const cut = (id: number) => ({ id, kind: 'pi.assistant', model: [{ stopReason: 'error', content: [{ type: 'text', text: 'It is' }] }] })
  assert.deepEqual(at(said('It is')), [{ type: 'text', delta: 'It is' }])
  assert.deepEqual(at({ retry: { at: 1 } }, [cut(1)]), [{ type: 'again' }, { type: 'status', text: 'Trying the model again' }])
  assert.deepEqual(at(said('It was')), [{ type: 'text', delta: 'It was' }])
  assert.deepEqual(at(undefined, [cut(2)]), [], 'the last try keeps what it wrote')
  const call = { type: 'toolCall', id: 'c9', name: 'write_file', arguments: {} }
  assert.deepEqual(at({ retry: { at: 1 } }, [{ id: 3, kind: 'pi.assistant', model: [{ stopReason: 'error', content: [{ type: 'text', text: 'It was' }, call] }] }])[1], { type: 'again' }, 'a step it never ran is not shown')
})

test('each block of thinking starts on its own line, so its title can be read', () => {
  const state = { seen: new Set<number>(), shown: { text: 0, thinking: 0 }, tools: new Map<string, string>() }
  const think = (...blocks: string[]) => eventsOf({ ...state, live: { generation: { message: { content: blocks.map((thinking) => ({ type: 'thinking', thinking })) } } } as never, entries: [] })
  assert.deepEqual(think('**Reading**'), [{ type: 'reasoning', delta: '**Reading**' }])
  assert.deepEqual(think('**Reading**', '**Comp'), [{ type: 'reasoning', delta: '\n\n**Comp' }])
})

test('a tool whose result is an error is reported as failed, never as completed', () => {
  const state = { seen: new Set<number>(), shown: { text: 0, thinking: 0 }, tools: new Map([['c1', 'in_progress'], ['c2', 'in_progress']]) }
  const slot = (callId: string) => ({ callId, name: 'terminal', status: 'done' })
  const result = (id: number, toolCallId: string, isError: boolean) => ({ id, kind: 'pi.tool-result', model: [{ role: 'toolResult', toolCallId, toolName: 'terminal', isError }] })
  const live = { tools: [slot('c1'), slot('c2')] } as never
  const ended = (toolCallId: string, status: string) => ({ type: 'tool', progress: { tool: 'terminal', toolCallId, status } })
  assert.deepEqual(eventsOf({ ...state, live, entries: [result(1, 'c1', true), result(2, 'c2', false)] as never }), [ended('c1', 'failed'), ended('c2', 'completed')])
  assert.deepEqual(eventsOf({ ...state, live, entries: [] }), [])
  assert.deepEqual(eventsOf({ ...state, live: { tools: [slot('c3')] } as never, entries: [result(3, 'c3', true)] as never, stopped: true }), [], 'a step cut by Stop did not fail')
})

test('a failed step says why in our own words, and what a command printed stays with the bot', () => {
  const state = { seen: new Set<number>(), shown: { text: 0, thinking: 0 }, tools: new Map<string, string>() }
  const result = (id: number, text: string, toolName = 'terminal') => ({ id, kind: 'pi.tool-result', model: [{ role: 'toolResult', toolCallId: `c${id}`, toolName, isError: true, content: [{ type: 'text', text }] }] })
  const refused = 'Out of compute credits. See Billing for hosting options.'
  const events = eventsOf({ ...state, live: undefined, entries: [result(1, `Error: ${refused}`), result(2, 'token=abc [exit code 1]'), result(3, `token=abc\n${TOO_LONG}\n[exit code 124]`), result(5, '[error] Validation failed for tool "call_tool":\n  - name: Required', 'call_tool'), result(4, '<harness>\n[error] No app named Ops. Your apps: CRM.\nUse list_apps.\n</harness>', 'call_app')] as never })
  assert.deepEqual(events.map((event) => event.type === 'tool' && (event.progress as { error?: string }).error), [refused, undefined, 'The command ran too long.', undefined, 'No app named Ops. Your apps: CRM.'])
})

test('a script that stopped to ask for an OK is asked, not failed', () => {
  const state = { seen: new Set<number>(), shown: { text: 0, thinking: 0 }, tools: new Map<string, string>() }
  const stopped = { id: 1, kind: 'pi.tool-result', model: [{ role: 'toolResult', toolCallId: 'c1', toolName: 'codemode', isError: true, content: [{ type: 'text', text: `Error: Asked. ${STOPPED_TO_ASK} Approving runs that one call.` }] }] }
  assert.deepEqual(eventsOf({ ...state, live: undefined, entries: [stopped] as never }), [{ type: 'tool', progress: { tool: 'codemode', toolCallId: 'c1', status: 'asked' } }])
})

test('a tool call that runs before its reply is saved waits for the name of what it calls', () => {
  const state = { seen: new Set<number>(), shown: { text: 0, thinking: 0 }, tools: new Map<string, string>() }
  const live = { tools: [{ callId: 'c1', name: 'call_tool', status: 'running' }] } as never
  assert.deepEqual(eventsOf({ ...state, live, entries: [] }), [])
  const saved = { id: 1, kind: 'pi.assistant', model: [{ content: [{ type: 'toolCall', id: 'c1', name: 'call_tool', arguments: { name: 'send_card', arguments: {} } }] }] }
  assert.deepEqual(eventsOf({ ...state, live, entries: [saved] as never }).map((event) => event.type === 'tool' && [(event.progress as { status: string }).status, (event.progress as { label?: string }).label]), [['pending', 'send_card'], ['in_progress', undefined]])
})

test('a finished reply that lands with its last fragment is shown once', () => {
  const state = { seen: new Set<number>(), shown: { text: 0, thinking: 0 }, tools: new Map<string, string>() }
  const message = { content: [{ type: 'text', text: 'Hi there' }] }
  assert.deepEqual(eventsOf({ ...state, live: { generation: { attempt: 1, message } } as never, entries: [] }), [{ type: 'text', delta: 'Hi there' }])
  assert.deepEqual(eventsOf({ ...state, live: { generation: { attempt: 1, message } } as never, entries: [{ id: 1, kind: 'pi.assistant', model: [message] }] as never }), [])
})

test('a message still running is joined, and one already answered is asked again', async () => {
  const sent: (string | undefined)[] = []
  const conversation = (status: string) => ({ submit: async ({ requestId }: { requestId?: string }) => {
    sent.push(requestId)
    return { id: sent.length, status: async () => ({ status: sent.length === 1 ? status : 'queued' }) }
  } }) as never
  await submit({ conversation: conversation('running'), content: 'hi', requestId: 's:m1' })
  assert.deepEqual(sent, ['s:m1'])
  sent.length = 0
  await submit({ conversation: conversation('done'), content: 'hi', requestId: 's:m1' })
  assert.equal(sent.length, 2)
  assert.match(sent[1]!, /^s:m1:\d+$/)
})

test('an input left queued behind an aborted run starts a run once the conversation is idle', async () => {
  const sent: string[] = []
  const conversation = { submit: async ({ type }: { type: string }) => { sent.push(type); return {} } } as never
  const queued = { status: async () => ({ status: 'queued' }) } as never
  const placed = { status: async () => ({ status: 'placed' }) } as never
  assert.equal(await unstick({ conversation, submission: queued, live: { run: { taskId: 1 } } as never }), false)
  assert.equal(await unstick({ conversation, submission: placed, live: {} as never }), false)
  assert.equal(await unstick({ conversation, submission: queued, live: {} as never }), true)
  assert.deepEqual(sent, ['continue'])
})

test('a failed model call says why and what to do next', () => {
  const said = (detail?: string, model = 'claude:sonnet') => modelFailure({ bot: { name: 'Rawi', model }, message: reasonOf({ reason: 'model_error', detail }), now: Date.parse('2026-12-29T09:00:00Z') })
  const limited = '429 {"type":"error","error":{"type":"rate_limit_error","message":"This request would exceed your account\'s rate limit. Please try again later."},"request_id":"req_1"}'
  assert.equal(said(limited), 'Claude can\'t take more requests right now. Try again in a few minutes, or pick another model in Rawi\'s settings.')
  assert.match(said('401 {"type":"error","error":{"type":"authentication_error","message":"Invalid bearer token"}}', 'codex:gpt-6-sol'), /^ChatGPT isn't connected any more\. .*Settings › AI Providers\.$/)
  assert.match(said('529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'), /^Claude can't take more requests right now/)
  for (const down of ['The upstream sent nothing for 60 seconds.', '502 {"error":{"message":"The upstream didn\'t answer (ECONNRESET)."}}', 'Connection error.']) assert.match(said(down), /^Claude isn't answering right now\. Try again/)
  assert.match(said('402 {"error":{"message":"Insufficient credits"}}', 'openrouter:x/y'), /^OpenRouter is out of credits\. Add some there/)
  assert.equal(said('400 {"error":{"message":"No model \\"x\\". Pick another."}}'), 'Rawi\'s model failed: No model "x".')
  assert.equal(said(), 'Claude stopped before it answered. Ask again, or pick another model in Rawi\'s settings.')
})

test('a used-up plan says when it is back, in the team\'s time', (t) => {
  t.mock.method(settings, 'timeZone', () => 'Asia/Amman')
  const windows = [{ kind: 'five_hour' as const, percent: 100, resetsAt: '2026-12-29T13:40:00.000Z' }, { kind: 'seven_day' as const, percent: 60, resetsAt: '2027-01-02T00:00:00.000Z' }]
  const latest = t.mock.method(seatLimits, 'latest', () => windows)
  const now = Date.parse('2026-12-29T09:00:00Z')
  const claude = () => modelFailure({ bot: { name: 'Rawi', model: 'claude:sonnet' }, message: '429 rate limit', now })
  assert.equal(claude(), 'Your Claude plan is used up until 4:40 PM. To go on now, pick another model in Rawi\'s settings.')
  latest.mock.mockImplementation(() => windows.map((window) => ({ ...window, percent: 100 })))
  assert.match(claude(), /until Saturday, January 2 at 3:00 AM\./)
  assert.match(modelFailure({ bot: { name: 'Rawi', model: 'codex:gpt-6-sol' }, message: 'You have hit your ChatGPT usage limit (plus plan). Try again in ~90 min.', now }), /^Your ChatGPT plan is used up until 1:30 PM\./)
})

test('while a script is being written the chat says so, with its description once that is whole', () => {
  const state = { seen: new Set<number>(), shown: { text: 0, thinking: 0 }, tools: new Map<string, string>() }
  const said = (block: object) => eventsOf({ ...state, live: { generation: { message: { content: [{ type: 'toolCall', id: 'c1', ...block }] } } } as never, entries: [] })
  const status = (text: string) => [{ type: 'status', text }]
  assert.deepEqual(said({ name: 'codemode', arguments: {} }), status('Writing a script'))
  assert.deepEqual(said({ name: 'codemode', arguments: { description: 'Compare the t' } }), status('Writing a script'))
  assert.deepEqual(said({ name: 'codemode', arguments: { description: 'Compare the two plans', code: 'con' } }), status('Compare the two plans'))
  assert.deepEqual(said({ name: 'terminal', arguments: {} }), [])
})
