import test from 'node:test'
import assert from 'node:assert/strict'
import { askFields, askTitle } from '../../src/asks/words.ts'

const ask = (kind: string, input: Record<string, unknown>, title = 'Do it') => ({ kind, input, title })

test('a request is titled with what it does', () => {
  assert.equal(askTitle(ask('call_tool', {}, 'Delete page in DeepWiki')), 'Delete page in DeepWiki')
  assert.equal(askTitle(ask('call_tool', { name: 'github_actions_run_trigger' }, 'Run actions trigger in GitHub')), 'Run GitHub workflows in GitHub')
})

test('settings are in words, never in code names or IDs', () => {
  assert.deepEqual(askFields(ask('add_secret', { name: 'STRIPE_KEY', hosts: ['api.stripe.com'], placement: 'header', header: 'Authorization: Bearer {value}' })), [['Key name', 'STRIPE_KEY'], ['Sent only to', 'api.stripe.com']])
  assert.deepEqual(askFields(ask('add_channel', { kind: 'telegram', botToken: 'x', ownerAddress: '123456', open: false, allowed: [] })), [['Your Telegram ID', '123456'], ['Who can message it', 'Only you']])
  assert.deepEqual(askFields(ask('add_channel', { kind: 'discord', allowed: ['1', '2'] })), [['Channels', '1, 2']])
  assert.deepEqual(askFields(ask('update_channel', { id: 'ch_1', allowed: ['1'] }, 'Change who can message it on Discord')), [['Channels', '1']])
  assert.deepEqual(askFields(ask('update_channel', { id: 'ch_1', open: false })), [['Who can message it', 'Only you and people you already allowed']])
  assert.deepEqual(askFields(ask('add_connection', { kind: 'linear', permissions: { create: 'allow' } })), [['Allowed', 'read, create'], ['Ask first', 'update, delete, other actions']])
  assert.deepEqual(askFields(ask('remove_channel', { id: 'ch_1', agent: 'Ops' })), [])
})

test('an action shows everything it was given, IDs included', () => {
  assert.deepEqual(askFields(ask('call_tool', { connectionId: 'cn_1', arguments: { issueId: 'ENG-1', notify: true, labels: [], body: { due_date: 'Friday' } } })), [['Issue id', 'ENG-1'], ['Notify', 'Yes'], ['Labels', 'None'], ['Body', 'Due date · Friday']])
})

test('posts and files each stand on their own, and times are in the reader’s time', () => {
  const at = '2027-01-02T08:00:00.000Z'
  const local = new Date(at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
  assert.deepEqual(askFields(ask('call_tool', { arguments: { posts: [{ text: 'One.' }, { text: 'Two.' }], files: [{ path: 'a.md', added: 2 }, { path: 'b.md' }], tags: ['x', 'y'], scheduledAt: at, day: '2027-01-02' } })), [
    ['Posts', 'One.\n\nTwo.'], ['Files', 'Path · a.md\nAdded · 2\n\nPath · b.md'], ['Tags', 'x, y'], ['Scheduled at', local], ['Day', '2027-01-02'],
  ])
})
