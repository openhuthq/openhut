import { test } from 'node:test'
import assert from 'node:assert/strict'
import { client } from '../../src/db/client.ts'

test('QueryClient disables refetchOnWindowFocus so switching tabs to copy secrets never drops dialog progress', () => {
  assert.equal(client.getDefaultOptions().queries?.refetchOnWindowFocus, false)
})
