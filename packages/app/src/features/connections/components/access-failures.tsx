import { useAccessChanges } from '@/db/access-changes'
import { useConnections } from '@/db/connections'
import { Feedback } from '@/components/feedback'
import { Button } from '@/components/ui/button'

export function AccessFailures() {
  const { changes, forget } = useAccessChanges()
  const connections = useConnections()
  return <>
    {connections.data?.map((connection) => {
      const failed = changes.filter((change) => !change.pending && change.connectionId === connection.id)
      if (!failed.length) return null
      const names = [...new Set(failed.map(({ agent: bot }) => bot.name))].join(', ')
      return <Feedback key={connection.id} error message={<>Couldn’t save changes for {names}. <a className="underline" href={`/connections/${encodeURIComponent(connection.id)}`}>Check access to {connection.name}</a> and try again. <Button variant="link" onClick={() => forget(connection.id)}>Dismiss</Button></>} />
    })}
  </>
}
