import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resetLabel, skillTitle } from '../../src/lib/format.ts'

test('a limit names the day it resets, and says today when it is today', () => {
  const now = new Date(2026, 11, 24, 9, 0)
  assert.equal(resetLabel(new Date(2026, 11, 24, 16, 40).toISOString(), now), 'Resets today at 4:40 PM')
  assert.equal(resetLabel(new Date(2026, 11, 27, 1, 0).toISOString(), now), 'Resets Sunday, Dec 27 at 1:00 AM')
})

test('a skill reads as a title, not as its folder name', () => {
  assert.deepEqual(['how-i-write', 'x-scheduling', 'seo_audit', 'Deploys'].map(skillTitle), ['How I write', 'X scheduling', 'SEO audit', 'Deploys'])
})
