import type { ToolCall, Work } from './thread.ts'

const ORDER: Record<ToolCall['kind'], number> = { delete: 0, change: 1, other: 2, read: 3 }
const SHOWN = new Set<ToolCall['status']>(['done', 'running'])

export function summaryOf(work: Work): string {
  const groups = new Map<string, ToolCall[]>()
  for (const call of work.calls.filter((each) => SHOWN.has(each.status))) groups.set(call.past, [...groups.get(call.past) ?? [], call])
  const ordered = [...groups.values()].sort((a, b) => ORDER[a[0].kind] - ORDER[b[0].kind])
  if (!ordered.length) return work.calls[0] ? `Tried to ${lower(work.calls[0].label)}` : ''
  const clauses = ordered.slice(0, 2).map((group, index) => {
    const clause = group.length > 1 ? `${group[0].past} ${times(group.length)}` : group[0].past
    return index ? lower(clause) : clause
  })
  const rest = ordered.slice(2).reduce((sum, group) => sum + group.length, 0)
  return rest ? `${clauses.join(', ')} and ${rest} more` : clauses.join(' and ')
}

export function troubleOf(work: Work) {
  const count = (status: ToolCall['status']) => work.calls.filter((call) => call.status === status).length
  return { failed: count('failed'), blocked: count('blocked') }
}

export function durationOf(ms: number): string {
  const seconds = Math.round(ms / 1000)
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

function times(count: number) {
  return count === 2 ? 'twice' : `${count} times`
}

function lower(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1)
}
