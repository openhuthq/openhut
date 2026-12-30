const STEADY_MS = 500

// Timers wrap a delay past 32 bits, so a time far in the past could wait for days.
export const steadyFor = ({ since, now = Date.now() }: { since: number; now?: number }): number => Math.max(0, since + STEADY_MS - now)
