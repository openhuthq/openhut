import { AiMagicIcon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { I, ROW, ROW_VALUE } from '@/components/kit'
import { useAgents, useUpdateAgent } from '@/lib/queries/agents'
import { useIsAdmin } from '@/lib/queries/people'
import { useComputerProviders } from '@/lib/queries/models'
import { ModelPicker, ModelValue } from '@/components/model-picker'
import { toastError } from '@/lib/toast'
import { open } from '@/lib/router'
import { useEffect, useState } from 'react'
import type { ProviderId } from '@openhut/common/models/provider.ts'
import { firstModel } from '@/lib/models'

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
  return <ModelPicker providers={providers} value={model} onPick={(key) => key && update.mutate({ model: key }, { onError: toastError })} onSetUp={admin && agent.canEdit ? setUp : undefined} disabled={!agent.canEdit} className={ROW} label="Model" row>
    <I icon={AiMagicIcon} size={15} className="text-mute" />Model<span className={ROW_VALUE}><ModelValue providers={providers} value={model} known={model === agent.model ? agent.modelName : null} /></span>
  </ModelPicker>
}
