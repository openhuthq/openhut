import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { Cancel01Icon, UnfoldMoreIcon } from '@hugeicons/core-free-icons'
import type { ProviderId } from '@openhut/common/models/provider.ts'
import { Button } from '@/components/ui/button'
import { useIsAdmin, useMe } from '@/lib/queries/people'
import { PersonFace } from '@/components/custom/person-face'
import { DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ErrorNote } from '@/components/error-note'
import { DialogCard, I, SOFT_TRIGGER } from '@/components/kit'
import { useCreateAgent } from '@/features/agents/api/agents'
import { useAgents } from '@/lib/queries/agents'
import { checkName, runsOnChoices } from '@/features/agents/form'
import { firstModel, stepOf } from '@/lib/models'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { DEVICE_ICONS } from '@/components/custom/device'
import { useComputers } from '@/lib/queries/computers'
import { HERE, type Computer } from '@/lib/openhut'
import { useComputerProviders } from '@/lib/queries/models'
import { ModelPicker } from '@/components/model-picker'
import { FacePicker } from '@/features/agents/components/face-picker'
import { AccessPicker, type Access } from '@/features/agents/components/access'
import { ComputerMenu } from '@/features/agents/components/move'
import { HarnessIcon, HarnessMenu, claudeCodeReady, modelFor, nameOf } from '@/features/agents/components/model-rows'
import type { Harness } from '@openhut/common/agents/agent.ts'
import { formValues } from '@/lib/form'
import { TOUCH, useMedia } from '@/lib/media'
import { open, useOpen } from '@/lib/router'
import { cn } from '@/lib/utils'

const NAMES = ['Juniper', 'Scout', 'Pepper', 'Atlas', 'Maple', 'Biscuit', 'Nova', 'Otto']

const PICKER = cn(SOFT_TRIGGER, 'w-[270px] min-w-0 max-w-full gap-2 phone:h-11 phone:w-auto phone:min-w-0 phone:max-w-[70%] phone:justify-end phone:border-0 phone:bg-transparent phone:px-0 phone:text-[16px] phone:text-mute phone:shadow-none phone:[&>span]:flex-initial phone:[&>span]:text-right')

export type ModelSteps = ComponentType<{ step: ProviderId | undefined; signing: boolean; prepare: boolean; onSigned: () => void }>

export function NewAgentDialog({ onClose, modelSteps }: { onClose: () => void; modelSteps: ModelSteps }) {
  return <DialogCard onClose={onClose} className="max-h-[calc(100vh-32px)] w-[480px] p-6 phone:bg-sidebar phone:px-4 phone:pt-2">
    <Button type="button" size="icon-sm" aria-label="Close" title="Close" className="absolute top-3 right-3 rounded-full phone:hidden" onClick={onClose}><I icon={Cancel01Icon} size={15} /></Button>
    <DialogTitle className="text-[15px]/[22px] font-medium phone:sr-only">New agent</DialogTitle>
    <AgentForm modelSteps={modelSteps} onClose={onClose} />
  </DialogCard>
}

function AgentForm({ modelSteps: Steps, onClose }: { modelSteps: ModelSteps; onClose: () => void }) {
  const createAgent = useCreateAgent()
  const touch = useMedia(TOUCH)
  const providers = useComputerProviders('local')
  const [picked, setPicked] = useState<string | null>(null)
  const [runsOn, setRunsOn] = useState(HERE)
  const [harness, setHarness] = useState<Harness>('hermes')
  const [access, setAccess] = useState<Access>({ shared: false, people: [] })
  const me = useMe().data?.user
  const computers = runsOnChoices(useComputers().data)
  const [wanted, setWanted] = useState<ProviderId>()
  const [signing, setSigning] = useState(false)
  const opened = useOpen()
  const setup = stepOf(opened)
  const taken = new Set(useAgents().data?.map((agent) => agent.name))
  const name = NAMES.find((each) => !taken.has(each)) ?? NAMES[0]
  const admin = useIsAdmin()
  const model = picked ?? firstModel(providers, harness === 'claude-code' ? 'claude' : undefined)
  const none = Boolean(providers && !providers.some((provider) => provider.connected))
  const added = wanted && providers?.find((provider) => provider.id === wanted)?.connected
  useEffect(() => {
    if (!added || !wanted) return
    setPicked(firstModel(providers, wanted))
    setWanted(undefined)
    if (setup) open()
  }, [added, wanted, providers, setup])
  const setUp = (id: ProviderId) => {
    setWanted(id)
    if (id === 'claude') setSigning(true)
    else open(id)
  }
  return <form className="flex w-full flex-col items-center gap-4" onSubmit={(event) => {
    if (event.target !== event.currentTarget) return
    const field = formValues(event)
    if (model) createAgent.mutate({ name: field('name').trim() || name, face: field('face'), model, runsOn, harness, ...access })
  }}>
    <div className="-mx-1 mt-2 hidden h-11 w-[calc(100%+8px)] items-center phone:flex">
      <Button type="button" variant="bare" className="h-11 flex-1 px-1 text-[16px] text-hue-blue" onClick={onClose}>Cancel</Button>
      <h2 className="m-0 text-[17px] font-semibold">New agent</h2>
      <span className="flex flex-1 justify-end"><Button type="submit" variant="bare" className="h-11 px-1 text-[16px] font-semibold text-hue-blue disabled:text-mute" disabled={createAgent.isPending || !model}>{createAgent.isPending ? 'Creating…' : 'Create'}</Button></span>
    </div>
    <Steps step={setup} signing={signing} prepare={none && admin} onSigned={() => setSigning(false)} />
    <FacePicker initial={null} compact />
    <Input name="name" required maxLength={40} defaultValue={name} placeholder={name} aria-label="Name" onInput={(event) => checkName(event.currentTarget)} autoFocus={!touch} autoComplete="off" spellCheck={false} enterKeyHint="go"
      className="h-auto w-full rounded-none border-0 bg-transparent p-0 text-center text-[22px]/[1.3] font-semibold shadow-none focus-visible:ring-0 text-ink outline-none placeholder:text-mute-2" />
    <div className="flex w-full flex-col divide-y divide-hair border-y border-hair text-left phone:overflow-hidden phone:rounded-2xl phone:border-0 phone:bg-card phone:px-0 dark:phone:bg-raised/75">
      <Row title="Model"><ModelPicker providers={providers} only={harness === 'claude-code' ? 'claude' : undefined} value={model} onPick={setPicked} onSetUp={admin ? setUp : undefined} label="Model" className={PICKER} /></Row>
      <Row title="Harness"><DropdownMenu>
        <DropdownMenuTrigger className={PICKER} aria-label={`Harness: ${nameOf(harness)}`}>
          <span className="shrink-0 text-mute"><HarnessIcon harness={harness} size={14} /></span>
          <span className="min-w-0 flex-1 truncate text-left">{nameOf(harness)}</span>
          <I icon={UnfoldMoreIcon} size={12} className="text-mute" />
        </DropdownMenuTrigger>
        <HarnessMenu value={harness} ready={claudeCodeReady(providers)} onPick={(next) => { setHarness(next); setPicked(modelFor({ harness: next, model, providers })) }} />
      </DropdownMenu></Row>
      <Row title="Runs on"><ComputerPicker computers={computers} value={runsOn} onPick={setRunsOn} admin={admin} /></Row>
      <Row title="Access"><AccessPicker owner={me?.email ?? ''} value={access} onChange={setAccess} className={PICKER} /></Row>
      <Row title="Owner"><span className={cn(PICKER, 'pointer-events-none')}>{me && <PersonFace name={me.name} email={me.email} size={16} />}<span className="min-w-0 flex-1 truncate text-left">{me?.name ?? ''}</span></span></Row>
    </div>
    <Button type="submit" variant="primary" className="h-10 w-full justify-center rounded-[10px] text-[15px] phone:hidden" disabled={createAgent.isPending || !model}>{createAgent.isPending ? 'Creating…' : 'Create agent'}</Button>
    <ErrorNote message={createAgent.error?.message} />
  </form>
}

function ComputerPicker({ computers, value, onPick, admin }: { computers: Computer[]; value: string; onPick: (id: string) => void; admin: boolean }) {
  const name = computers.find((computer) => computer.id === value)?.name ?? 'This server'
  return <DropdownMenu>
    <DropdownMenuTrigger className={PICKER} aria-label={`Runs on: ${name}`}>
      <I icon={DEVICE_ICONS.server} size={14} className="shrink-0 text-mute" />
      <span className="min-w-0 flex-1 truncate text-left">{name}</span>
      <I icon={UnfoldMoreIcon} size={12} className="text-mute" />
    </DropdownMenuTrigger>
    <ComputerMenu computers={computers} value={value} admin={admin} onPick={onPick} />
  </DropdownMenu>
}

function Row({ title, children }: { title: string; children: ReactNode }) {
  return <div className="flex min-h-12 items-center justify-between gap-3 py-2 phone:ml-3.5 phone:min-h-11 phone:py-0 phone:pr-3.5">
    <span className="w-[72px] shrink-0 text-[13px] font-medium whitespace-nowrap phone:w-auto phone:text-[16px] phone:font-normal">{title}</span>
    {children}
  </div>
}
