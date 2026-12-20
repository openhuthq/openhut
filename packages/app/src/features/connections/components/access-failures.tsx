import { useAccessChanges } from '@/lib/queries/access-changes'
import { useConnections } from '@/lib/queries/connections'
import { Feedback } from '@/components/feedback'

export function AccessFailures() {
  const { changes } = useAccessChanges()
  const connections = useConnections()
  return <>
    {connections.data?.map((connection) => {
      const failed = changes.filter((change) => !change.pending && change.connectionId === connection.id)
      if (!failed.length) return null
      const names = [...new Set(failed.map(({ agent: bot }) => bot.name))].join(', ')
      return <Feedback key={connection.id} error message={<>Couldn’t save changes for {names}. <a className="underline" href={`/connections/${encodeURIComponent(connection.id)}`}>Check access to {connection.name}</a> and try again.</>} />
    })}
  </>
}
