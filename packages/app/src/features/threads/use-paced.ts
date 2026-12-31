import { useEffect, useReducer, useRef } from 'react'
import { paced, type Paced } from '@openhut/common/threads/paced.ts'

// The words to show of a text that is still coming: whole blocks, a step at a time. What was there when the chat opened shows at once.
export function usePaced({ text, id, live }: { text: string; id: number; live: boolean }): string {
  const was = useRef<Paced & { id?: number }>(undefined)
  const [ticks, tick] = useReducer((count: number) => count + 1, 0)
  const now = Date.now()
  const before = was.current?.id === id ? was.current : undefined
  if (live) was.current = { ...paced({ was: was.current ? before : { text, shown: text, at: now, heard: now }, text, now }), id }
  else was.current = { id: -1, text: '', shown: '', at: 0, heard: 0 }
  const { due } = was.current
  useEffect(() => {
    if (due === undefined) return
    const timer = setTimeout(tick, Math.max(0, due - Date.now()))
    return () => clearTimeout(timer)
  }, [due, ticks])
  return live ? was.current.shown : text
}
