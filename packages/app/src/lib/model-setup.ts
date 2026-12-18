import { createContext, useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Provider, ProviderId } from '@openhut/common/models/provider.ts'
import { firstModel } from '@/lib/models'
import { PROVIDERS_KEY } from '@/lib/query-keys'

type Selection = { id: ProviderId; pick: (model: string) => void }

// Only the picker that started this setup can select a model. A background
// refresh (including a previous attempt's response) is not a completion.
export function useModelSetup(active: ProviderId | undefined) {
  const client = useQueryClient()
  const trigger = useRef<HTMLButtonElement>(null)
  const previous = useRef(active)
  const pending = useRef<Selection | undefined>(undefined)
  useEffect(() => {
    if (previous.current && !active) trigger.current?.focus({ preventScroll: true })
    previous.current = active
    if (pending.current?.id !== active) pending.current = undefined
  }, [active])
  return {
    trigger,
    begin(id: ProviderId, pick: Selection['pick']) {
      pending.current = { id, pick }
    },
    complete(id: ProviderId) {
      const selection = pending.current
      if (active !== id || selection?.id !== id) return false
      pending.current = undefined
      const model = firstModel(client.getQueryData<Provider[]>(PROVIDERS_KEY), id)
      if (model) selection.pick(model)
      return true
    },
  }
}

export const ModelSetup = createContext<ReturnType<typeof useModelSetup> | null>(null)
