import type React from 'react'
import { AiMagicIcon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { I, ROW, ROW_VALUE } from '@/components/kit'
import { useUpdateAgent } from '@/lib/queries/agents'
import { useIsAdmin } from '@/lib/queries/people'
import { useProviders } from '@/lib/queries/models'
import { ModelPicker, ModelValue } from '@/components/model-picker'
import { toastError } from '@/lib/toast'
import { open } from '@/lib/router'
import { useEffect, useState } from 'react'
import type { ProviderId } from '@openhut/common/models/provider.ts'
import { firstModel } from '@/lib/models'

export function useAgentProviders(_agent: Agent) {
  return useProviders().data
}

export function ModelRows({ agent, lead, className = ROW }: { agent: Agent; lead?: React.ReactNode; className?: string }) {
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
  return <ModelPicker providers={providers} value={model} effort={(update.isPending ? update.variables.effort : undefined) ?? agent.effort} onEffort={(effort) => effort !== agent.effort && update.mutate({ effort }, { onError: toastError })} onPick={(key) => key && update.mutate({ model: key }, { onError: toastError })} onSetUp={admin && agent.canEdit ? setUp : undefined} disabled={!agent.canEdit} className={className} label="Model" row>
    {lead ?? <I icon={AiMagicIcon} size={15} className="text-mute" />}Model<span className={ROW_VALUE}><ModelValue providers={providers} value={model} known={model === agent.model ? agent.modelName : null} effort={agent.effort} /></span>
  </ModelPicker>
}
