import { authoritative } from '@/lib/grant-list'
import { ErrorNote } from '@/components/error-note'
import { PageHeader, DesktopNav } from '@/components/page-header'
import { PHONE, useMedia } from '@/lib/media'
import { ConnectionPage, CONNECTION_BODY, CONNECTION_FOOT } from './connection-page'
import { accountNote } from '../presentation.ts'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Button } from '@/components/ui/button'
import { DialogTitle } from '@/components/ui/dialog'
import { ConfirmButton } from '@/components/confirm-button'
import { Glyph } from '@/components/glyph'
import { DialogCard, Loading } from '@/components/kit'
import { connectionBrand, kindNote } from '@/config/catalog'
import { useConnections } from '@/lib/queries/connections'
import { useDeleteGrant, useGrants } from '@/lib/queries/grants'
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
  const writable = bot.canEdit && authoritative(connections) && authoritative(grants)
  const content = error ? <ErrorNote message={error.message} />
    : !connections.data || !grants.data ? <Loading />
    : !connection || !grant ? <ErrorNote message="This app is no longer available to this bot." /> : <>
        {connection.kind === 'github' && <Repositories disabled={!writable} connection={connection} />}
        <Capabilities disabled={!writable} connection={connection} bots={[bot]} marked={marked} title={`What ${bot.name} can do`} />
      </>
  const removeAction = grant && connection && writable && <ConfirmButton variant="destructive-ghost" question={`Remove ${connection?.name ?? 'this app'} from ${bot.name}?`} detail={`${bot.name} stops being able to use it. Other bots keep it.`} action="Remove"
        failure="Couldn’t remove access. Check this bot’s access and try again." onConfirm={() => remove.mutateAsync(grant).then(onClose)}>Remove from {bot.name}</ConfirmButton>
  if (phone) return <ConnectionPage modal title={connection?.name ?? 'Permissions'} onClose={onClose}>
    <div className={CONNECTION_BODY}>
      {connection && <span className="text-sm text-mute">{accountNote({ title: connection.name, note: kindNote(connection) })}</span>}
      {content}
    </div>
    {removeAction && <div className={CONNECTION_FOOT}>{removeAction}</div>}
  </ConnectionPage>
  return <DialogCard onClose={onClose} className="max-h-[min(720px,calc(100vh-48px))] w-[560px] gap-0 overflow-hidden p-0">
    <PageHeader as={DialogTitle} trailing={<DesktopNav onClick={onClose} />} className="mt-3 mb-0"
      title={<>{connection && <Glyph name={connectionBrand(connection)} size={28} />}<span className="min-w-0">{connection?.name ?? '…'}</span></>} />
    {connection && <p className="mx-6 mt-0 mb-3 truncate text-[13px] text-mute">{kindNote({ ...connection, account: connection.account.split(' · ')[0] })}</p>}
    <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-auto px-6 pb-2">
      {content}
    </div>
    <div className="flex items-center gap-2 px-6 pt-4 pb-6">
      {removeAction}
      <Button type="button" variant="secondary" className="ml-auto" onClick={onClose}>Done</Button>
    </div>
  </DialogCard>
}
