import { test } from 'node:test'
import assert from 'node:assert/strict'
import { KEY_PROVIDERS } from '../../src/models/provider.ts'

test('OpenHut is managed, so the API key list never offers it', () => {
  assert.deepEqual(KEY_PROVIDERS.map((info) => info.id), ['openrouter', 'openai', 'compatible'])
})
