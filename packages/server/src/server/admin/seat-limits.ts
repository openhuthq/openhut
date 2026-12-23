import type { SeatWindow } from '@openhut/common/admin/admin.ts'
import { orgScope } from '../platform/org-scope.ts'

const WINDOWS = [{ kind: 'five_hour', header: '5h' }, { kind: 'seven_day', header: '7d' }] as const
const seen = new Map<string, SeatWindow[]>()

export const seatLimits = {
  observe(headers: Headers): void {
    const windows = limitsFrom(headers)
    if (windows.length) seen.set(orgScope.current(), windows)
  },
  // A window that has reset says nothing about the new one, which Claude reports with its next reply.
  latest: (): SeatWindow[] => (seen.get(orgScope.current()) ?? []).filter(({ resetsAt }) => !resetsAt || Date.parse(resetsAt) > Date.now()),
}

export function limitsFrom(headers: Headers): SeatWindow[] {
  return WINDOWS.flatMap(({ kind, header }) => {
    const used = headers.get(`anthropic-ratelimit-unified-${header}-utilization`)
    const reset = Number(headers.get(`anthropic-ratelimit-unified-${header}-reset`))
    if (used === null || !Number.isFinite(Number(used))) return []
    return [{ kind, percent: Math.round(Number(used) * 100), resetsAt: reset > 0 ? new Date(reset * 1000).toISOString() : null }]
  })
}
