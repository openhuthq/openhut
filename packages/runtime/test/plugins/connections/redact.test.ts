import { test } from 'node:test'
import assert from 'node:assert/strict'
import { redact, redactValues } from '../../../src/plugins/connections/redact.ts'

test('secret-looking values are hidden before the agent sees them', () => {
  const cluster = JSON.stringify({ name: 'prod-db', connection: { uri: 'postgresql://doadmin:s3cret@db.example.com:25060/defaultdb', password: 's3cret', user: 'doadmin' }, private_key: '-----BEGIN', api_token: 'dop_v1_x', size: 2 }, null, 2)
  const hidden = redact(cluster)
  assert.doesNotMatch(hidden, /s3cret|BEGIN|dop_v1/)
  assert.match(hidden, /"password": "\[hidden\]"/)
  assert.match(hidden, /postgresql:\/\/doadmin:\[hidden\]@db\.example\.com/)
  assert.match(hidden, /"name": "prod-db"/)
  assert.equal(redact('client_secret: abc\nhost: x'), 'client_secret: [hidden]\nhost: x')
  assert.equal(redact('Connection_String=Server=x;Password=y'), 'Connection_String=[hidden]')
  assert.equal(redact('no secrets here'), 'no secrets here')
})

test('call arguments lose their secret values by name and keep everything else as it was', () => {
  const args = { apiKey: 'x', headers: { Authorization: 'Bearer x' }, tokens: ['x'], max_tokens: 5, url: 'https://me:x@example.com', sql: 'select 1;\ntoken = 2; drop table users' }
  assert.deepEqual(redactValues(args), { apiKey: '[hidden]', headers: { Authorization: '[hidden]' }, tokens: '[hidden]', max_tokens: 5, url: 'https://me:[hidden]@example.com', sql: args.sql })
})
