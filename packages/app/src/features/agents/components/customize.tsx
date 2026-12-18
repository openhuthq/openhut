import { PageHeader, DesktopNav } from '@/components/page-header'
import { PHONE, useMedia } from '@/lib/media'
import { useId, useState } from 'react'
import { ConfirmDialog } from '@/components/confirm-button'
import { discardKickoff, hasPendingKickoff, releaseKickoff } from '@/lib/kickoff'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Button } from '@/components/ui/button'
import { DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { DialogCard } from '@/components/kit'
import { useUpdateAgent } from '@/lib/queries/agents'
import { useDeleteAgent } from '@/features/agents/api/agents'
import { lookOf } from '@/components/agent-face'
import { FacePicker } from '@/features/agents/components/face-picker'
import { checkName } from '@/features/agents/form'
import { formValues } from '@/lib/form'

export function CustomizeDialog({ agent, draft = false, onClose }: { agent: Agent; draft?: boolean; onClose: () => void }) {
  const phone = useMedia(PHONE)
  const formId = useId()
  const updateAgent = useUpdateAgent(agent.id)
  const remove = useDeleteAgent(agent.id)
  const [discard, setDiscard] = useState(false)
  const cancel = () => {
    if (updateAgent.isPending || remove.isPending) return
    if (draft && hasPendingKickoff(agent.id)) setDiscard(true)
    else onClose()
  }
  return <DialogCard phoneTitle="Customize"
    phoneAction={<Button form={formId} type="submit" variant="ghost" className="phone:px-2 text-action" disabled={updateAgent.isPending}>{updateAgent.isPending ? 'Saving…' : 'Save'}</Button>}
    onClose={cancel} className="max-h-[calc(100vh-32px)] w-[480px] items-center p-6 text-center phone:gap-2 phone:px-4 [&_form>*]:shrink-0 [&_form>div>*]:shrink-0">
    <ConfirmDialog open={discard} onOpenChange={setDiscard} question={`Discard ${agent.name}?`} detail="This deletes the new agent created from the template." action="Discard" onConfirm={async () => {
      if (!hasPendingKickoff(agent.id)) return
      await remove.mutateAsync()
      discardKickoff(agent.id)
    }} />
    <form id={formId} className="contents" onSubmit={(event) => {
      const field = formValues(event)
      updateAgent.mutate({ name: field('name').trim(), face: field('face') }, { onSuccess: () => { releaseKickoff(agent.id); onClose() } })
    }}>
      {!phone && <PageHeader as={DialogTitle} trailing={<DesktopNav onClick={cancel} />} title="Customize" className="mb-0 w-full px-0 text-left" />}
      <div className="contents phone:in-data-keyboard:hidden">
        <FacePicker initial={agent.face ?? JSON.stringify(lookOf(agent))} />
      </div>
      <Input name="name" autoComplete="off" required maxLength={40} defaultValue={agent.name} aria-label="Name" onInput={(event) => checkName(event.currentTarget)} className="h-10 phone:h-11 rounded-lg text-center text-base font-medium" />
      {!phone && <Button type="submit" size="lg" className="w-full" disabled={updateAgent.isPending}>{updateAgent.isPending ? 'Saving…' : 'Save'}</Button>}
      {updateAgent.error && <p role="alert" className="m-0 text-xs text-fail">{updateAgent.error.message}</p>}
    </form>
  </DialogCard>
}
