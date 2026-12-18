import { useSyncExternalStore } from 'react'
import type { Ask } from '@openhut/common/asks/ask.ts'
import type { Answer } from '@/lib/queries/asks'

export const HOLD_MS = 5000
export const SETTLE_MS = 400

export type Held = { ask: Ask; answer: Answer; said: string }
type State = { held?: Held; away: readonly string[]; errors: Readonly<Record<string, string>> }
type Send = (held: Held) => Promise<unknown>

export function createHold() {
  let state: State = { away: [], errors: {} }
  let timer: ReturnType<typeof setTimeout> | undefined
  let sender: Send | undefined
  let answeredAt = -Infinity
  let sending: Promise<unknown> = Promise.resolve()
  const listeners = new Set<() => void>()
  const set = (next: Partial<State>) => {
    state = { ...state, ...next }
    for (const listener of listeners) listener()
  }
  const back = (id: string) => ({ away: state.away.filter((each) => each !== id) })
  const settling = () => Date.now() - answeredAt < SETTLE_MS

  const flush = (): Promise<unknown> => {
    const { held } = state
    if (!held || !sender) return sending
    clearTimeout(timer)
    const { id } = held.ask
    const sent = sender(held).then(() => set(back(id)), (error: Error) => set({ ...back(id), errors: { ...state.errors, [id]: error.message } }))
    sending = Promise.all([sending, sent])
    set({ held: undefined })
    return sending
  }

  return {
    read: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    settling,
    hold: ({ held, send }: { held: Held; send: Send }) => {
      if (settling()) return
      void flush()
      answeredAt = Date.now()
      sender = send
      const { [held.ask.id]: _, ...errors } = state.errors
      set({ held, away: [...state.away, held.ask.id], errors })
      timer = setTimeout(flush, HOLD_MS)
    },
    undo: () => {
      if (!state.held) return
      clearTimeout(timer)
      answeredAt = -Infinity
      set({ held: undefined, ...back(state.held.ask.id) })
    },
    flush,
  }
}

export const hold = createHold()

export function useHold() {
  return useSyncExternalStore(hold.subscribe, hold.read)
}
