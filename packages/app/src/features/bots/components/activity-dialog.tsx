import type { Bot } from '@openhut/common/bots/bot.ts'
import { LoadError } from '@/components/error-note'
import { StatusMark } from '@/components/status-mark'
import { Row, Rows, SettingsSkeleton } from '@/components/rows'
import { EmptyState } from '@/components/empty-state'
import { activityLines } from '@/features/bots/activity'
import { useBotEvents, useConnections } from '@/db/connections'
import { ago } from '@/lib/format'

export function ActivityList({ bot }: { bot: Bot }) {
  const events = useBotEvents(bot.id)
  const connections = useConnections().data ?? []
  return <>
    <LoadError of={events} />
    {!events.data && !events.error && <SettingsSkeleton plain count={4} />}
    {events.data?.length === 0 && <EmptyState art="activity" title="All quiet" line={`Everything ${bot.name} does with your connections shows up here.`} />}
    <Rows>{activityLines({ events: events.data ?? [], connections }).map((line) => <Row key={line.id} icon={<StatusMark mark={line.mark} size={20} />} title={<span title={line.tool} className="block whitespace-normal wrap-anywhere">{line.title}</span>}
      note={[line.note, line.times > 1 && `${line.times} times`].filter(Boolean).join(' · ')}>
      <span className="text-caption text-mute">{ago(line.at)} ago</span>
    </Row>)}</Rows>
  </>
}
