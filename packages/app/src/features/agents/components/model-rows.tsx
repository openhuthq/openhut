import { AiMagicIcon, CpuIcon, UnfoldMoreIcon } from '@hugeicons/core-free-icons'
import type { Agent, Harness } from '@openhut/common/agents/agent.ts'
import type { Provider } from '@openhut/common/models/provider.ts'
import { Choice, I, MenuCard, ROW, ROW_VALUE } from '@/components/kit'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useAgents, useUpdateAgent } from '@/lib/queries/agents'
import { useComputerProviders } from '@/lib/queries/models'
import { ModelPicker, ModelValue } from '@/components/model-picker'
import { toastError } from '@/lib/toast'
import { navigate } from '@/lib/router'
import { Glyph } from '@/components/glyph'
import { find, firstModel, glyphOf } from '@/lib/models'

export const HARNESSES: { id: Harness; name: string; note: string }[] = [
  { id: 'hermes', name: 'Hermes', note: 'Default. Built for people: chat, every channel, memory.' },
  { id: 'claude-code', name: 'Claude Code', note: 'Built for code: repos, PRs, tests.' },
]

export const NO_CLAUDE_CODE = 'Connect Claude in Models first'

export function claudeCodeReady(providers: Provider[] | undefined): boolean {
  return providers?.some((provider) => provider.id === 'claude' && provider.connected && provider.models.some((model) => model.on)) ?? false
}

export function modelFor({ harness, model, providers }: { harness: Harness; model: string | null; providers: Provider[] | undefined }): string | null {
  if (harness !== 'claude-code' || model?.startsWith('claude:')) return model
  return firstModel(providers, 'claude')
}

function useAgentProviders(agent: Agent) {
  const computer = useAgents().data?.find((each) => each.id === agent.id)?.computer ?? 'local'
  const theirs = useComputerProviders(computer)
  const mine = useComputerProviders('local')
  return theirs ?? mine
}

export function ModelRows({ agent }: { agent: Agent }) {
  const providers = useAgentProviders(agent)
  const update = useUpdateAgent(agent.id)
  const model = (update.isPending ? update.variables.model : undefined) ?? agent.model
  return <ModelPicker providers={providers} only={agent.harness === 'claude-code' ? 'claude' : undefined} value={model} onPick={(key) => key && update.mutate({ model: key }, { onError: toastError })} disabled={!agent.canEdit} className={ROW} label="Model" title="Model">
    <ModelIcon value={model} providers={providers} />Model<span className={ROW_VALUE}><ModelValue providers={providers} value={model} known={model === agent.model ? agent.modelName : null} /></span>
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
    <HarnessMenu value={harness} ready={claudeCodeReady(providers)} onPick={pick} />
  </DropdownMenu>
}

export function HarnessMenu({ value, ready, align = 'end', onPick }: { value: Harness; ready: boolean; align?: 'start' | 'end'; onPick: (harness: Harness) => void }) {
  return <MenuCard title="Harness" align={align}>
    {HARNESSES.map((each) => {
      const off = each.id === 'claude-code' && !ready && value !== each.id
      return <Choice key={each.id} icon={each.id === 'claude-code' ? <Glyph name="claude" size={14} /> : <I icon={CpuIcon} size={15} />} name={each.name} note={off ? NO_CLAUDE_CODE : each.note}
        selected={value === each.id} onClick={() => off ? navigate('/settings/models') : onPick(each.id)} />
    })}
  </MenuCard>
}

export function nameOf(harness: Harness): string {
  return HARNESSES.find((each) => each.id === harness)?.name ?? 'Hermes'
}

function ModelIcon({ value, providers }: { value: string | null; providers: Parameters<typeof find>[0]['providers'] }) {
  const { split } = find({ providers, key: value })
  if (!split) return <I icon={AiMagicIcon} size={15} className="text-mute" />
  return <Glyph name={split.provider === 'claude' ? 'claude' : glyphOf(split)} size={15} />
}
