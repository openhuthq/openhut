import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pretty } from '../../src/threads/json.ts'

test('JSON on one line is laid out, and anything else stays as it is', () => {
  assert.equal(pretty('{"a":[1,"x"]}'), '{\n  "a": [\n    1,\n    "x"\n  ]\n}')
  assert.equal(pretty('{"a":'), '{"a":')
  assert.equal(pretty('{"id":1234567890123456789}'), '{"id":1234567890123456789}')
  assert.equal(pretty('{"id":"1234567890123456789"}'), '{\n  "id": "1234567890123456789"\n}')
})
