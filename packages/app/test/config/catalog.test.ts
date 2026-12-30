import { test } from 'node:test'
import assert from 'node:assert/strict'
import { byName, searchConnections } from '../../src/config/catalog.ts'

test('a connection search that finds nothing offers Composio and a custom MCP server instead of an empty list', () => {
  const rows = [{ kind: 'github', name: 'GitHub' }, { kind: 'composio', name: 'Composio' }, { kind: 'mcp', name: 'Custom MCP' }]
  const search = (query: string) => searchConnections({ rows, query, words: (row) => row.name, kind: (row) => row.kind })
  assert.deepEqual(search(' git'), { found: [rows[0]], missed: false })
  assert.deepEqual(search('airtable'), { found: [rows[1], rows[2]], missed: true })
  assert.deepEqual(search(''), { found: rows, missed: false })
})

test('names with numbers sort the way people count', () => {
  assert.deepEqual(byName(['Helper 10', 'helper 2', 'Growth', 'Helper 1'], (name) => name), ['Growth', 'Helper 1', 'helper 2', 'Helper 10'])
})
