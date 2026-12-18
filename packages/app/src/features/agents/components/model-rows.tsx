import type React from 'react'
import { AiMagicIcon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { I, ROW, ROW_VALUE } from '@/components/kit'
import { useUpdateAgent } from '@/lib/queries/agents'
import { useIsAdmin } from '@/lib/queries/people'
import { useProviders } from '@/lib/queries/models'
import { ModelPicker, ModelValue } from '@/components/model-picker'
import { Feedback } from '@/components/feedback'
import { open } from '@/lib/router'
import { useContext } from 'react'
import type { ProviderId } from '@openhut/common/models/provider.ts'
import { ModelSetup } from '@/lib/model-setup'

export function useAgentProviders(_agent: Agent) {
  return useProviders().data
}

export function ModelRows({ agent, lead, className = ROW }: { agent: Agent; lead?: React.ReactNode; className?: string }) {
  const providers = useAgentProviders(agent)
  const update = useUpdateAgent(agent.id)
  const admin = useIsAdmin()
  const setup = useContext(ModelSetup)
  const model = (update.isPending ? update.variables.model : undefined) ?? agent.model
  const effort = (update.isPending ? update.variables.effort : undefined) ?? agent.effort
  const setUp = (id: ProviderId) => {
    setup?.begin(id, (model) => update.mutate({ model }))
    open(id)
  }
  const effortOnly = update.variables && 'effort' in update.variables && !('model' in update.variables)
  return <>
    <ModelPicker ref={setup?.trigger} providers={providers} value={model} effort={effort} phoneTitle={`${agent.name}’s model`} onEffort={(effort) => effort !== agent.effort && update.mutate({ effort })} onPick={(key, draft) => key && update.mutate({ model: key, ...draft && { effort: draft } })} onSetUp={admin && agent.canEdit ? setUp : undefined} disabled={!agent.canEdit} className={className} label="Model" row>
      {lead ?? <I icon={AiMagicIcon} size={15} className="text-mute" />}Model<span className={ROW_VALUE}><ModelValue providers={providers} value={model} known={model === agent.model ? agent.modelName : null} effort={effort} /></span>
    </ModelPicker>
    <Feedback className="px-3 py-2" error={update.error} message={effortOnly ? 'Couldn’t save effort. Choose it again.' : 'Couldn’t save the model. Choose a model again.'} />
  </>
}
