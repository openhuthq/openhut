import type { ConnectionEvent } from '@openhut/common/connections/connection.ts'
import type { Mark } from '../../components/status-mark'
import { toolLabel } from '../../lib/tool-label.ts'

const OUTCOMES = {
  allowed: { mark: 'done', word: '' },
  asked: { mark: 'needs', word: 'Asked for your OK' },
  denied: { mark: 'stopped', word: 'Not allowed' },
  failed: { mark: 'failed', word: 'Failed' },
} satisfies Record<ConnectionEvent['outcome'], { mark: Mark; word: string }>

type Deed = Pick<ConnectionEvent, 'id' | 'at' | 'tool' | 'reason' | 'outcome' | 'approvedBy' | 'connectionId'>
export type ActivityLine = { id: string; at: string; tool: string; mark: Mark; title: string; note: string; times: number }

// The bot says in one sentence why it calls an app. Git and web requests have only their address and an HTTP code.
export function activityLines({ events, connections }: { events: Deed[]; connections: { id: string; kind: string; name: string }[] }): ActivityLine[] {
  const lines: ActivityLine[] = []
  const answered = new Set<string>()
  for (const event of events) {
    const call = `${event.tool} ${event.reason}`
    if (event.approvedBy) answered.add(call)
    // The answer has a line of its own, right above this one.
    if (event.outcome === 'asked' && answered.delete(call)) continue
    const { mark, word } = outcomeOf(event)
    const connection = connections.find(({ id }) => id === event.connectionId)
    const title = /^HTTP \d+$/.test(event.reason) || !event.reason.includes(' ') ? named({ event, kind: connection?.kind }) : event.reason.replace(/\.$/, '')
    const note = [connection?.name ?? (event.tool.startsWith('github ') ? 'GitHub' : ''), word].filter(Boolean).join(' · ')
    const last = lines.at(-1)
    if (last?.title === title && last.note === note) last.times++
    else lines.push({ id: event.id, at: event.at, tool: event.tool, mark, title, note, times: 1 })
  }
  return lines
}

function named({ event: { tool, outcome }, kind }: { event: Deed; kind?: string }): string {
  const name = kind ? tool.replace(`${kind}_`, '') : tool
  if (outcome === 'allowed') return toolLabel(name)
  return `${outcome === 'asked' ? 'Asked to' : 'Tried to'} ${toolLabel(name, 'now')}`
}

function outcomeOf({ outcome, approvedBy }: Deed): { mark: Mark; word: string } {
  if (!approvedBy) return OUTCOMES[outcome]
  if (outcome === 'denied') return { ...OUTCOMES.denied, word: `${approvedBy} said no` }
  return { mark: outcome === 'failed' ? 'failed' : 'done', word: `${approvedBy} said yes${outcome === 'failed' ? ', then it failed' : ''}` }
}
