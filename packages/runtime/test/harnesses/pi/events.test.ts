import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eventsOf, submit } from '../../../src/harnesses/pi/index.ts'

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
