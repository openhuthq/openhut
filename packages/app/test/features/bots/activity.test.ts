import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activityLines } from '../../../src/features/bots/activity.ts'

const connections = [{ id: 'cn_g', kind: 'gmail', name: 'Gmail' }]
const event = { at: '2026-12-30T10:00:00Z', connectionId: 'cn_g', approvedBy: null, outcome: 'allowed' as const }
const shown = (events: Parameters<typeof activityLines>[0]['events']) => activityLines({ events, connections }).map(({ title, note, times }) => [title, note, times])

test('activity says what the bot was doing, in its own words, and who said yes', () => {
  assert.deepEqual(shown([
    { ...event, id: '3', tool: 'gmail_search_threads', reason: 'Find the reply from Acme.' },
    { ...event, id: '2', tool: 'gmail_send', reason: 'Send the reply you approved', approvedBy: 'Maya' },
    { ...event, id: '1', tool: 'gmail_send', reason: 'Send the reply you approved', outcome: 'asked' },
    { ...event, id: '0', tool: 'gmail_send', reason: 'Thank Acme for the call', outcome: 'asked' },
  ]), [['Find the reply from Acme', 'Gmail', 1], ['Send the reply you approved', 'Gmail · Maya said yes', 1], ['Thank Acme for the call', 'Gmail · Asked for your OK', 1]])
})

test('git requests have no words of their own, and the same one in a row is one line', () => {
  const fetched = { ...event, connectionId: null, tool: 'github fetch from acme/web', reason: 'HTTP 200' }
  assert.deepEqual(shown([{ ...fetched, id: '4' }, { ...fetched, id: '3' }, { ...fetched, id: '2', reason: 'HTTP 403', outcome: 'failed' }, { ...fetched, id: '1' }]),
    [['Read code in acme/web', 'GitHub', 2], ['Tried to read code in acme/web', 'GitHub · Failed', 1], ['Read code in acme/web', 'GitHub', 1]])
})
