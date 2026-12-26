import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderBlockReact } from '@tanstack/markdown/react'
import { savedTable, tableId } from '../../../src/features/threads/table.ts'

const sample = [
  '| Rank | Who | Why |',
  '| --- | --- | --- |',
  ...Array.from({ length: 5 }, (_, i) => `| ${i + 1} | **Seg ${i + 1}** | Pain |`),
].join('\n')
const message = (text: string) => ({ id: 'm1', role: 'assistant' as const, parts: [{ type: 'text', text }] })

test('existing table URLs reopen from saved history before their message is mounted', () => {
  const other = message(sample.replace('Seg 1', 'Changed'))
  const messages = [message('Earlier reply\n\n' + sample), other]
  // The original link is the hash of the rendered table text without markdown.
  const table = savedTable(messages, '12pw7l9', [])
  assert.ok(table)
  assert.equal(table.rows.length, 5)
  assert.equal(tableId(renderBlockReact(table)), '12pw7l9')
  assert.equal(savedTable([other], '12pw7l9', []), undefined)
})

test('finds a formatted table in a quote and skips code samples and non-message data', () => {
  const id = tableId('NameValueNext42')
  const table = '|Name|Value|\n|---|---|\n|[Next](https://example.org)|`42`|'
  assert.equal(savedTable([message('~~~\n' + table + '\n~~~')], id, []), undefined)
  assert.equal(savedTable([{ ...message(''), parts: [{ type: 'reasoning', text: table }] }], id, []), undefined)
  const quoted = table.split('\n').map(line => '> ' + line).join('\n')
  assert.ok(savedTable([message(quoted)], id, []))
})
