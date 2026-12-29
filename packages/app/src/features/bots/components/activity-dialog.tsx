import type { ConnectionEvent } from '@openhut/common/connections/connection.ts'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { LoadError } from '@/components/error-note'
import { StatusMark, type Mark } from '@/components/status-mark'
import { Row, Rows, SettingsSkeleton } from '@/components/rows'
import { EmptyState } from '@/components/empty-state'
import { useBotEvents, useConnections } from '@/db/connections'
import { ago } from '@/lib/format'
import { toolLabel } from '@/lib/tool-label'

const OUTCOMES = {
  allowed: { mark: 'done', word: 'Done' },
  asked: { mark: 'needs', word: 'Asked for your OK' },
  denied: { mark: 'stopped', word: 'Not allowed' },
  failed: { mark: 'failed', word: 'Failed' },
} satisfies Record<string, { mark: Mark; word: string }>

function sentenceOf({ outcome, tool }: { outcome: ConnectionEvent['outcome']; tool: string }) {
  if (outcome === 'allowed') return toolLabel(tool)
  return `${outcome === 'asked' ? 'Asked to' : 'Tried to'} ${toolLabel(tool, 'now')}`
}

function outcomeOf(event: ConnectionEvent) {
  if (!event.approvedBy) return OUTCOMES[event.outcome]
  if (event.outcome === 'denied') return { ...OUTCOMES.denied, word: `${event.approvedBy} said no` }
  return { mark: event.outcome === 'failed' ? 'failed' as const : 'done' as const, word: `${event.approvedBy} said yes${event.outcome === 'failed' ? ', then it failed' : ''}` }
}

export function ActivityList({ bot }: { bot: Bot }) {
  const events = useBotEvents(bot.id)
  const connections = useConnections().data ?? []
  return <>
    <LoadError of={events} />
    {!events.data && !events.error && <SettingsSkeleton plain count={4} />}
    {events.data?.length === 0 && <EmptyState art="activity" title="All quiet" line={`Everything ${bot.name} does with your connections shows up here.`} />}
    <Rows>{events.data?.map((event) => {
      const connection = connections.find((each) => each.id === event.connectionId)
      const outcome = outcomeOf(event)
      const app = connection?.name ?? (event.tool.startsWith('github ') ? 'GitHub' : undefined)
      const tool = connection ? event.tool.replace(`${connection.kind}_`, '') : event.tool
      return <Row key={event.id} icon={<StatusMark mark={outcome.mark} size={20} label="" />} title={<span title={`${event.tool}: ${event.reason}`}>{sentenceOf({ outcome: event.outcome, tool })}</span>}
        note={app ? `${app} · ${outcome.word}` : outcome.word}>
        <span className="text-caption text-mute">{ago(event.at)} ago</span>
      </Row>
    })}</Rows>
  </>
}
