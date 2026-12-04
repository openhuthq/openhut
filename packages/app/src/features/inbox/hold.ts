import type { Ask } from '@openhut/common/asks/ask.ts'
import type { Answer } from '@/lib/queries/asks'

export const HOLD_MS = 5000

export type Held = { ask: Ask; answer: Answer; said: string }
type State = { held?: Held; away: readonly string[]; errors: Readonly<Record<string, string>> }
type Send = (held: Held) => Promise<unknown>

export function createHold() {
  let state: State = { away: [], errors: {} }
  let timer: ReturnType<typeof setTimeout> | undefined
  let sender: Send | undefined
  const listeners = new Set<() => void>()
  const set = (next: Partial<State>) => {
    state = { ...state, ...next }
    for (const listener of listeners) listener()
  }
  const back = (id: string) => ({ away: state.away.filter((each) => each !== id) })

  const flush = () => {
    const { held } = state
    if (!held || !sender) return
    clearTimeout(timer)
    const { id } = held.ask
    const sending = sender(held)
    set({ held: undefined })
    void sending.then(() => set(back(id)), (error: Error) => set({ ...back(id), errors: { ...state.errors, [id]: error.message } }))
  }

  return {
    read: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    hold: ({ held, send }: { held: Held; send: Send }) => {
      flush()
      sender = send
      const { [held.ask.id]: _, ...errors } = state.errors
      set({ held, away: [...state.away, held.ask.id], errors })
      timer = setTimeout(flush, HOLD_MS)
    },
    undo: () => {
      if (!state.held) return
      clearTimeout(timer)
      set({ held: undefined, ...back(state.held.ask.id) })
    },
    flush,
  }
}

export const hold = createHold()
