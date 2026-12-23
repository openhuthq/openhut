import { useCallback, useSyncExternalStore } from 'react'

export const PHONE = '(max-width: 640px), (pointer: coarse) and (max-height: 500px)'
export const TOUCH = '(pointer: coarse)'

const lists = new Map<string, MediaQueryList>()
const listOf = (query: string) => lists.get(query) ?? lists.set(query, matchMedia(query)).get(query)!

export function useMedia(query: string) {
  const subscribe = useCallback((listener: () => void) => {
    const list = listOf(query)
    list.addEventListener('change', listener)
    return () => list.removeEventListener('change', listener)
  }, [query])
  return useSyncExternalStore(subscribe, () => listOf(query).matches, () => false)
}
