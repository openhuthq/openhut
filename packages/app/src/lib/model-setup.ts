import { createContext, useEffect, useRef } from 'react'
import type { ProviderId } from '@openhut/common/models/provider.ts'
import { providers } from '@/db/models'
import { firstModel } from '@/lib/models'

type Selection = { id: ProviderId; pick: (model: string) => void }

// Only the picker that started this setup can select a model. A background
// refresh (including a previous attempt's response) is not a completion.
export function useModelSetup(active: ProviderId | undefined) {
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
      const model = firstModel(providers.read(), id)
      if (model) selection.pick(model)
      return true
    },
  }
}

export const ModelSetup = createContext<ReturnType<typeof useModelSetup> | null>(null)
