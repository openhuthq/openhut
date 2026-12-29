import { test } from 'node:test'
import assert from 'node:assert/strict'
import { personNamed, titleParts } from '../../../src/features/artifacts/artifact.ts'

test('file titles keep a short identifying suffix together with the extension', () => {
  assert.deepEqual(titleParts('mobile_release_candidate_2026_12_15_final.csv'), { start: 'mobile_release_candidate_2026_12_15_', end: 'final.csv' })
  assert.deepEqual(titleParts('backup-v2.tar.gz'), { start: 'backup-', end: 'v2.tar.gz' })
  assert.deepEqual(titleParts('report.PDF'), { start: '', end: 'report.PDF' })
  assert.deepEqual(titleParts('Release notes'), { start: 'Release notes', end: '' })
})

test('wrapping preserves the complete artifact title, including Unicode and long tokens', () => {
  for (const title of ['.gitignore', '😀'.repeat(30) + '.png', 'x'.repeat(200) + '.xlsx', 'Notes for Q4']) {
    const { start, end } = titleParts(title)
    assert.equal(start + end, title)
    assert.ok(start.isWellFormed() && end.isWellFormed())
  }
})

test('adding a person takes a whole email or a name that only one teammate has', () => {
  const people = [{ name: 'Maya', email: 'maya@acme.example' }, { name: 'May', email: 'may@acme.example' }, { name: 'Mark', email: 'mark@acme.example' }]
  assert.deepEqual(personNamed({ typed: 'mark', people }), { email: 'mark@acme.example' })
  assert.deepEqual(personNamed({ typed: 'May', people }), { email: 'may@acme.example' })
  assert.deepEqual(personNamed({ typed: 'ma', people }), { problem: 'More than one person has that name. Use their email.' })
  assert.deepEqual(personNamed({ typed: 'zoe', people }), { problem: 'No one in your team by that name. Try their email.' })
  assert.deepEqual(personNamed({ typed: 'dana@north', people }), { problem: 'That email isn’t complete.' })
  assert.deepEqual(personNamed({ typed: 'dana@north.example', people }), { email: 'dana@north.example' })
})
