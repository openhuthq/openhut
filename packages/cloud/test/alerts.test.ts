import assert from 'node:assert/strict'
import { test } from 'node:test'
import { useFakes } from './kit.ts'
import { checks, p95, runChecks } from '../src/alerts.ts'
import { record } from '../src/db.ts'

const fakes = useFakes()

test('p95 picks the slow tail', () => {
  assert.equal(p95([]), 0)
  assert.equal(p95(Array.from({ length: 100 }, (_, i) => i + 1)), 95)
})

test('every Ops #16 signal is checked, and a failing one posts once', async () => {
  const names = (await checks()).map((check) => check.name)
  assert.deepEqual(names, ['sync', 'wakes', 'boat errors', 'boat starts', 'openrouter balance', 'spend per hour', 'awake with no turn', 'snapshots', 'dead letters', 'disk', 'certificate'])
  await runChecks()
  await runChecks()
  assert.equal(fakes.alerts.filter((text) => text.includes('Check failing: sync')).length, 1)
  await record({ kind: 'sync_ok' })
  await runChecks()
  assert.ok(fakes.alerts.some((text) => text.includes('Check back to normal: sync')))
})
