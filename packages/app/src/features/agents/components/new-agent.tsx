import { PageHeader, DesktopNav } from '@/components/page-header'
import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { DEFAULT_EFFORT, type Effort, type ProviderId } from '@openhut/common/models/provider.ts'
import { Button } from '@/components/ui/button'
import { useIsAdmin, useMe } from '@/lib/queries/people'
import { PersonFace } from '@/components/custom/person-face'
import { PhoneHeader } from '@/components/push-list'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ErrorNote } from '@/components/error-note'
import { DialogCard, SOFT_TRIGGER } from '@/components/kit'
import { useCreateAgent } from '@/features/agents/api/agents'
import { useAgents } from '@/lib/queries/agents'
import { checkName, suggestedAgentName } from '@/features/agents/form'
import { ModelSetup, useModelSetup } from '@/lib/model-setup'
import { firstModel, stepOf } from '@/lib/models'
import { useProviders } from '@/lib/queries/models'
import { ModelPicker } from '@/components/model-picker'
import { FacePicker } from '@/features/agents/components/face-picker'
import { AccessPicker, type Access } from '@/features/agents/components/access'
import { formValues } from '@/lib/form'
import { PHONE, TOUCH, useMedia } from '@/lib/media'
import { open, useOpen } from '@/lib/router'
import { cn } from '@/lib/utils'

const PICKER = cn(SOFT_TRIGGER, 'w-[270px] phone:h-11 phone:w-auto phone:min-w-0 phone:max-w-[70%] phone:justify-end phone:border-0 phone:bg-transparent phone:px-0 phone:text-[16px] phone:text-mute phone:shadow-none phone:[&>span]:flex-initial phone:[&>span]:text-right')

export type ModelSteps = ComponentType<{ step: ProviderId | undefined; signing: boolean; prepare: boolean; onSigned: () => void }>

export function NewAgentDialog({ onClose, modelSteps }: { onClose: () => void; modelSteps: ModelSteps }) {
  if (useMedia(PHONE)) return <Dialog size="full" label="New agent" onClose={onClose} className="flex-col">
    <AgentForm modelSteps={modelSteps} onClose={onClose} />
  </Dialog>
  return <DialogCard onClose={onClose} className="max-h-[calc(100vh-32px)] w-[480px] p-6 phone:bg-sidebar phone:px-4 phone:pt-2">
    <PageHeader as={DialogTitle} trailing={<DesktopNav onClick={onClose} />} title="New agent" className="mb-0 w-full px-0 text-left" />
    <AgentForm modelSteps={modelSteps} onClose={onClose} />
  </DialogCard>
}

function AgentForm({ modelSteps: Steps, onClose }: { modelSteps: ModelSteps; onClose: () => void }) {
  const createAgent = useCreateAgent()
  const touch = useMedia(TOUCH)
  const phone = useMedia(PHONE)
  const providers = useProviders().data
  const [picked, setPicked] = useState<string | null>()
  const [effort, setEffort] = useState<Effort>(DEFAULT_EFFORT)
  const [access, setAccess] = useState<Access>({ shared: false, people: [] })
  const me = useMe().data?.user
  const [signing, setSigning] = useState(false)
  const opened = useOpen()
  const setup = stepOf(opened)
  const agents = useAgents().data
  const [editedName, setEditedName] = useState<string>()
  const admin = useIsAdmin()
  const model = picked === undefined ? firstModel(providers) : picked
  // Keep the pre-setup choice, including None, across late provider refreshes.
  useEffect(() => {
    if (setup && providers && picked === undefined) setPicked(model)
  }, [setup, providers, picked, model])
  const none = Boolean(providers && !providers.some((provider) => provider.connected))
  const selection = useModelSetup(signing ? 'claude' : setup)
  const setUp = (id: ProviderId) => {
    setPicked(model)
    selection.begin(id, setPicked)
    if (id === 'claude') setSigning(true)
    else open(id)
  }
  return <form className="flex w-full flex-col items-center gap-4 phone:min-h-0 phone:flex-1 phone:items-stretch phone:gap-0" onSubmit={(event) => {
    if (event.target !== event.currentTarget) return
    const field = formValues(event)
    const name = field('name').trim()
    if (model && name) createAgent.mutate({ name, face: field('face'), model, effort, ...access })
  }}>
    <div className="hidden shrink-0 phone:block">
      <PhoneHeader title="New agent" label="New agent" onClose={onClose} action={<Button type="submit" variant="ghost" className="px-2 text-action hover:text-action" disabled={createAgent.isPending || !model}>Create</Button>} />
    </div>
    <div className="contents phone:flex phone:min-h-0 phone:flex-1 phone:flex-col phone:items-center phone:gap-4 phone:overflow-y-auto phone:overscroll-contain phone:pb-4 phone:px-4 phone:[&>*]:shrink-0">
      <ModelSetup value={selection}><Steps step={setup} signing={signing} prepare={none && admin} onSigned={() => setSigning(false)} /></ModelSetup>
      <FacePicker initial={null} compact>{(head) => {
        const suggestion = suggestedAgentName(head, agents ?? [])
        return <Input name="name" required maxLength={40} value={editedName ?? suggestion} placeholder={suggestion} aria-label="Name"
          onChange={(event) => { setEditedName(event.currentTarget.value); checkName(event.currentTarget) }} autoFocus={!touch && !phone} autoComplete="off" spellCheck={false} enterKeyHint="go"
          className="h-auto w-full rounded-none border-0 bg-transparent p-0 text-center text-[22px]/[1.3] font-semibold shadow-none focus-visible:ring-0 text-ink outline-none placeholder:text-mute-2" />
      }}</FacePicker>
      <div className="flex w-full flex-col divide-y divide-hair border-y border-hair text-left phone:overflow-hidden phone:rounded-2xl phone:border-0 phone:bg-card phone:px-0 dark:phone:bg-raised/75">
        <Row title="Model"><ModelPicker ref={selection.trigger} providers={providers} value={model} phoneTitle="New agent model" onPick={(key, draft) => { setPicked(key); if (draft) setEffort(draft) }} effort={effort} onEffort={setEffort} onSetUp={admin ? setUp : undefined} label="Model" className={PICKER} /></Row>
        <Row title="Access"><AccessPicker owner={me?.email ?? ''} value={access} onChange={setAccess} className={PICKER} /></Row>
        <Row title="Owner"><span className={cn(PICKER, 'pointer-events-none')}>{me && <PersonFace name={me.name} email={me.email} size={16} />}<span className="min-w-0 flex-1 truncate text-left">{me?.name ?? ''}</span></span></Row>
      </div>
      <Button type="submit" size="lg" className="w-full phone:hidden" disabled={createAgent.isPending || !model}>Create agent</Button>
      <ErrorNote message={createAgent.error?.message} />
    </div>
  </form>
}

function Row({ title, children }: { title: string; children: ReactNode }) {
  return <div className="flex min-h-12 items-center justify-between gap-3 py-2 phone:ml-3.5 phone:min-h-11 phone:py-0 phone:pr-3.5">
    <span className="w-[72px] shrink-0 text-[13px] font-medium whitespace-nowrap phone:w-auto phone:text-[16px] phone:font-normal">{title}</span>
    {children}
  </div>
}
