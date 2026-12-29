import { test } from 'node:test'
import assert from 'node:assert/strict'
import { limitsFrom, seatLimits } from '../../../src/server/admin/seat-limits.ts'
import { migrate } from '../../../src/server/platform/db.ts'
import { orgScope } from '../../../src/server/platform/org-scope.ts'
import { settings } from '../../../src/server/platform/settings.ts'

await migrate()

const used = (share: string) => new Headers({ 'anthropic-ratelimit-unified-5h-utilization': share })

test('a team sees only its own Claude limits', () => {
  orgScope.run('org_a', () => seatLimits.observe(used('0.8')))
  assert.deepEqual(orgScope.run('org_b', () => seatLimits.latest()), [])
  orgScope.run('org_b', () => seatLimits.observe(used('0.1')))
  assert.equal(orgScope.run('org_a', () => seatLimits.latest())[0]?.percent, 80)
  assert.equal(orgScope.run('org_b', () => seatLimits.latest())[0]?.percent, 10)
})

test('the seat\'s limits come from the unified rate-limit headers, only the windows Claude reports', () => {
  const headers = new Headers({
    'anthropic-ratelimit-unified-7d-utilization': '0.64',
    'anthropic-ratelimit-unified-7d-reset': '1794693600',
    'anthropic-ratelimit-unified-status': 'allowed',
  })
  assert.deepEqual(limitsFrom(headers), [{ kind: 'seven_day', percent: 64, resetsAt: '2026-11-14T22:00:00.000Z' }])
  assert.deepEqual(limitsFrom(new Headers({ 'anthropic-ratelimit-unified-5h-utilization': '0.051' })), [{ kind: 'five_hour', percent: 5, resetsAt: null }])
  assert.deepEqual(limitsFrom(new Headers()), [])
})

test('a window that has already reset is left out until Claude reports the new one', () => {
  const at = (offset: number) => String(Math.round(Date.now() / 1000) + offset)
  const latest = orgScope.run('org_c', () => {
    seatLimits.observe(new Headers({
      'anthropic-ratelimit-unified-5h-utilization': '0.9', 'anthropic-ratelimit-unified-5h-reset': at(-60),
      'anthropic-ratelimit-unified-7d-utilization': '0.2', 'anthropic-ratelimit-unified-7d-reset': at(3600),
    }))
    return seatLimits.latest()
  })
  assert.deepEqual(latest.map(({ kind }) => kind), ['seven_day'])
})

test('the limits outlive a restart, and another sign-in starts without them', async () => {
  await orgScope.run('org_d', async () => {
    await settings.setSeatToken('sk-ant-oat01-first')
    await settings.setSeatLimits({ seatAt: settings.seatAt(), windows: [{ kind: 'five_hour', percent: 30, resetsAt: null }] })
    await settings.reload()
    assert.equal(seatLimits.latest()[0]?.percent, 30)
    await settings.setSeatAt('2026-12-01T00:00:00.000Z')
    assert.deepEqual(seatLimits.latest(), [])
  })
})
