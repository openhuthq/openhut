import type { SeatWindow } from '@openhut/common/admin/admin.ts'
import { log } from '../platform/events.ts'
import { orgScope } from '../platform/org-scope.ts'
import { settings, type SeatLimits } from '../platform/settings.ts'

const WINDOWS = [{ kind: 'five_hour', header: '5h' }, { kind: 'seven_day', header: '7d' }] as const
const seen = new Map<string, SeatLimits>()

export const seatLimits = {
  observe(headers: Headers): void {
    const windows = limitsFrom(headers)
    if (!windows.length) return
    const limits = { seatAt: settings.seatAt(), windows }
    const known = JSON.stringify(kept()) === JSON.stringify(limits)
    seen.set(orgScope.current(), limits)
    if (!known) settings.setSeatLimits(limits).catch((error: unknown) => log.warn({ event: 'seat_limits.save_failed', error: String(error) }))
  },
  // A window that has reset says nothing about the new one, which Claude reports with its next reply. Another sign-in has its own.
  latest(): SeatWindow[] {
    const limits = kept()
    if (limits?.seatAt !== settings.seatAt()) return []
    return limits.windows.filter(({ resetsAt }) => !resetsAt || Date.parse(resetsAt) > Date.now())
  },
}

const kept = (): SeatLimits | undefined => seen.get(orgScope.current()) ?? settings.seatLimits()

export function limitsFrom(headers: Headers): SeatWindow[] {
  return WINDOWS.flatMap(({ kind, header }) => {
    const used = headers.get(`anthropic-ratelimit-unified-${header}-utilization`)
    const reset = Number(headers.get(`anthropic-ratelimit-unified-${header}-reset`))
    if (used === null || !Number.isFinite(Number(used))) return []
    return [{ kind, percent: Math.round(Number(used) * 100), resetsAt: reset > 0 ? new Date(reset * 1000).toISOString() : null }]
  })
}
