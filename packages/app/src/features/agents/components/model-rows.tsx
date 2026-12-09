import { AiMagicIcon, CpuIcon, UnfoldMoreIcon } from '@hugeicons/core-free-icons'
import type { Agent, Harness } from '@openhut/common/agents/agent.ts'
import type { Provider } from '@openhut/common/models/provider.ts'
import { Choice, I, MenuCard, ROW, ROW_VALUE } from '@/components/kit'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useAgents, useUpdateAgent } from '@/lib/queries/agents'
import { useIsAdmin } from '@/lib/queries/people'
import { useComputerProviders } from '@/lib/queries/models'
import { ModelPicker, ModelValue } from '@/components/model-picker'
import { toastError } from '@/lib/toast'
import { navigate, open } from '@/lib/router'
import { useEffect, useState } from 'react'
import type { ProviderId } from '@openhut/common/models/provider.ts'
import { Glyph } from '@/components/glyph'
import hermesLogo from '@/assets/hermes.png'
import { firstModel } from '@/lib/models'

export const HARNESSES: { id: Harness; name: string }[] = [
  { id: 'hermes', name: 'Hermes' },
  { id: 'claude-code', name: 'Claude Code' },
  { id: 'codex', name: 'Codex' },
  { id: 'pi', name: 'OpenHut (beta)' },
]

export function modelsFor(harness: Harness): { only?: ProviderId; except?: ProviderId } {
  if (harness === 'claude-code') return { only: 'claude' }
  return harness === 'codex' ? { except: 'claude' } : {}
}

function otherModel(providers: Provider[] | undefined): string | null {
  return providers?.filter((provider) => provider.id !== 'claude').map((provider) => firstModel(providers, provider.id)).find(Boolean) ?? null
}

export function claudeCodeReady(providers: Provider[] | undefined): boolean {
  return providers?.some((provider) => provider.id === 'claude' && provider.connected && provider.models.some((model) => model.on)) ?? false
}

export function modelFor({ harness, model, providers }: { harness: Harness; model: string | null; providers: Provider[] | undefined }): string | null {
  if (harness === 'codex') return model && !model.startsWith('claude:') ? model : otherModel(providers)
  if (harness !== 'claude-code' || model?.startsWith('claude:')) return model
  return firstModel(providers, 'claude')
}

export function useAgentProviders(agent: Agent) {
  const computer = useAgents().data?.find((each) => each.id === agent.id)?.computer ?? 'local'
  const theirs = useComputerProviders(computer)
  const mine = useComputerProviders('local')
  return theirs ?? mine
}

export function ModelRows({ agent }: { agent: Agent }) {
  const providers = useAgentProviders(agent)
  const update = useUpdateAgent(agent.id)
  const admin = useIsAdmin()
  const [wanted, setWanted] = useState<ProviderId>()
  const model = (update.isPending ? update.variables.model : undefined) ?? agent.model
  const added = wanted && providers?.find((provider) => provider.id === wanted)?.connected
  const { mutate } = update
  useEffect(() => {
    if (!added || !wanted) return
    const first = firstModel(providers, wanted)
    if (first) mutate({ model: first }, { onError: toastError })
    setWanted(undefined)
    open()
  }, [added, wanted, providers, mutate])
  const setUp = (id: ProviderId) => {
    setWanted(id)
    open(id)
  }
  return <ModelPicker providers={providers} {...modelsFor(agent.harness)} value={model} onPick={(key) => key && update.mutate({ model: key }, { onError: toastError })} onSetUp={admin && agent.canEdit ? setUp : undefined} disabled={!agent.canEdit} className={ROW} label="Model" row>
    <I icon={AiMagicIcon} size={15} className="text-mute" />Model<span className={ROW_VALUE}><ModelValue providers={providers} value={model} known={model === agent.model ? agent.modelName : null} /></span>
  </ModelPicker>
}

export function HarnessRow({ agent }: { agent: Agent }) {
  const providers = useAgentProviders(agent)
  const update = useUpdateAgent(agent.id)
  const harness = (update.isPending ? update.variables.harness : undefined) ?? agent.harness
  const pick = (next: Harness) => {
    const model = modelFor({ harness: next, model: agent.model, providers })
    update.mutate(model && model !== agent.model ? { harness: next, model } : { harness: next }, { onError: toastError })
  }
  return <DropdownMenu>
    <DropdownMenuTrigger className={ROW} disabled={!agent.canEdit} aria-label={`Harness: ${nameOf(harness)}`}>
      <I icon={CpuIcon} size={15} className="shrink-0 text-mute" /><span className="shrink-0">Harness</span>
      <span className={ROW_VALUE}><span className="truncate">{nameOf(harness)}</span><I icon={UnfoldMoreIcon} size={12} className="text-mute" /></span>
    </DropdownMenuTrigger>
    <HarnessMenu value={harness} ready={claudeCodeReady(providers)} codexReady={!!otherModel(providers)} onPick={pick} row />
  </DropdownMenu>
}

export function HarnessMenu({ value, ready, codexReady, row, onPick }: { value: Harness; ready: boolean; codexReady: boolean; row?: boolean; onPick: (harness: Harness) => void }) {
  return <MenuCard label="Harness" row={row}>
    {HARNESSES.map((each) => {
      const needs = (each.id === 'claude-code' && !ready && 'Connect Claude') || (each.id === 'codex' && !codexReady && 'Connect a model')
      const off = !!needs && value !== each.id
      return <Choice key={each.id} icon={<HarnessIcon harness={each.id} />} name={each.name} detail={off ? needs : undefined}
        selected={value === each.id} onClick={() => off ? navigate('/settings/models') : onPick(each.id)} />
    })}
  </MenuCard>
}

export function HarnessIcon({ harness, size = 16 }: { harness: Harness; size?: number }) {
  if (harness === 'codex') return <Glyph name="codex" size={size} />
  if (harness === 'pi') return <I icon={CpuIcon} size={size} className="shrink-0 text-mute" />
  return harness === 'claude-code' ? <Glyph name="claude" size={size} /> : <img src={hermesLogo} alt="" width={size} height={size} className="shrink-0 rounded-full bg-white" />
}

export function nameOf(harness: Harness): string {
  return HARNESSES.find((each) => each.id === harness)?.name ?? 'Hermes'
}
