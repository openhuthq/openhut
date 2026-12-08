import { Cancel01Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Button } from '@/components/ui/button'
import { DialogTitle } from '@/components/ui/dialog'
import { ConfirmButton } from '@/components/confirm-button'
import { Glyph } from '@/components/glyph'
import { DialogCard, I, Loading } from '@/components/kit'
import { connectionBrand, kindNote } from '@/config/catalog'
import { useConnections } from '@/lib/queries/connections'
import { useDeleteGrant, useGrants } from '@/lib/queries/grants'
import { Capabilities, Repositories } from '@/features/connections/components/capabilities'
import { toastError } from '@/lib/toast'

export function ToolPermissionsDialog({ agent, connectionId, onClose }: { agent: Agent; connectionId: string; onClose: () => void }) {
  const connection = useConnections().data?.find((each) => each.id === connectionId)
  const grant = useGrants({ agentId: agent.id }).data?.find((each) => each.connectionId === connectionId)
  const remove = useDeleteGrant()
  const marked = decodeURIComponent(location.hash.slice(1))
  return <DialogCard onClose={onClose} className="max-h-[min(720px,calc(100vh-48px))] w-[560px] gap-0 overflow-hidden p-0">
    <div className="flex items-center gap-3 px-6 pt-6 pb-4">
      {connection && <Glyph name={connectionBrand(connection)} size={28} />}
      <span className="flex min-w-0 flex-1 flex-col">
        <DialogTitle className="truncate text-base/[22px] font-medium">{connection?.name ?? '…'}</DialogTitle>
        {connection && <span className="truncate text-[12.5px] text-mute">{kindNote({ ...connection, account: connection.account.split(' · ')[0] })}</span>}
      </span>
      <Button variant="ghost" type="button" size="icon-sm" aria-label="Close" title="Close" tabIndex={-1} className="-mt-1 -mr-2" onClick={onClose}><I icon={Cancel01Icon} size={15} /></Button>
    </div>
    <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-auto px-6 pb-2">
      {!connection ? <Loading /> : <>
        {connection.kind === 'github' && <Repositories connection={connection} />}
        <Capabilities connection={connection} agents={[agent]} marked={marked} title={`What ${agent.name} can do`} />
      </>}
    </div>
    <div className="flex items-center gap-2 px-6 pt-4 pb-6">
      {grant && agent.canEdit && <ConfirmButton variant="destructive" question={`Remove ${connection?.name ?? 'this app'} from ${agent.name}?`} detail={`${agent.name} stops being able to use it. Other agents keep it.`} action="Remove"
        onConfirm={() => remove.mutate(grant, { onSuccess: onClose, onError: toastError })}>Remove from {agent.name}</ConfirmButton>}
      <Button type="button" className="ml-auto" onClick={onClose}>Done</Button>
    </div>
  </DialogCard>
}
