import { settled } from '@/lib/grant-list'
import { ErrorNote, LoadError } from '@/components/error-note'
import { PHONE, useMedia } from '@/lib/media'
import { ConnectionPage, ConnectionBody, ConnectionFoot } from './connection-page'
import { accountNote } from '../presentation.ts'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Button } from '@/components/ui/button'
import { ConfirmButton } from '@/components/confirm-button'
import { Loading } from '@/components/status'
import { DialogCard } from '@/components/window'
import { kindNote } from '@/config/catalog'
import { notice } from '@/lib/toast'
import { useConnections, useDeleteGrant, useGrants } from '@/db/connections'
import { Capabilities, Repositories } from '@/features/connections/components/capabilities'

export function ToolPermissionsDialog({ bot, connectionId, onClose }: { bot: Bot; connectionId: string; onClose: () => void }) {
  const connections = useConnections()
  const grants = useGrants({ agentId: bot.id })
  const connection = connections.data?.find((each) => each.id === connectionId)
  const grant = grants.data?.find((each) => each.connectionId === connectionId)
  const remove = useDeleteGrant()
  const marked = decodeURIComponent(location.hash.slice(1))
  const phone = useMedia(PHONE)
  const error = connections.error ?? grants.error
  const writable = bot.canEdit && settled(connections) && settled(grants)
  const content = error ? <LoadError of={[connections, grants]} />
    : !connections.data || !grants.data ? <Loading />
    : !connection || !grant ? <ErrorNote message="This connection is no longer available to this bot." /> : <>
        {connection.kind === 'github' && <Repositories disabled={!writable} connection={connection} />}
        <Capabilities disabled={!writable} connection={connection} bots={[bot]} marked={marked} title={`What ${bot.name} can do`} />
      </>
  const removeAction = grant && connection && writable && <ConfirmButton variant="destructive-ghost" question={`Remove ${connection?.name ?? 'this connection'} from ${bot.name}?`} detail={`${bot.name} stops being able to use it. Other bots keep it.`} action="Remove" onConfirm={() => {
    remove.mutateAsync(grant).catch(() => notice({ title: `Couldn’t remove ${connection.name} from ${bot.name}`, note: `${bot.name} can still use it. Try again.`, failure: true }))
    onClose()
  }}>Remove from {bot.name}</ConfirmButton>
  if (phone) return <ConnectionPage modal title={connection?.name ?? 'Permissions'} onClose={onClose}>
    <ConnectionBody>
      {connection && <span className="text-sm text-mute">{accountNote({ title: connection.name, note: kindNote(connection) })}</span>}
      {content}
    </ConnectionBody>
    {removeAction && <ConnectionFoot>{removeAction}</ConnectionFoot>}
  </ConnectionPage>
  return <DialogCard title={connection?.name ?? 'Permissions'} onClose={onClose} className="max-h-[min(720px,calc(100vh-48px))] w-[560px] overflow-hidden">
    {connection && <p className="m-0 -mt-3 truncate text-caption text-mute">{kindNote({ ...connection, account: connection.account.split(' · ')[0] })}</p>}
    <div className="-mx-5 flex min-h-0 flex-1 flex-col gap-6 overflow-auto px-5">
      {content}
    </div>
    <div className="flex items-center gap-2">
      {removeAction}
      <Button variant="secondary" className="ml-auto" onClick={onClose}>Done</Button>
    </div>
  </DialogCard>
}
