import { useEffect } from 'react'

const positions = new Map<string, number>()

export function useScrollMemory({ key, element }: { key: string; element: HTMLElement | null }) {
  useEffect(() => {
    if (!element) return
    const saved = positions.get(key)
    if (saved) element.scrollTop = saved
    const onScroll = () => positions.set(key, element.scrollTop)
    element.addEventListener('scroll', onScroll, { passive: true })
    return () => element.removeEventListener('scroll', onScroll)
  }, [key, element])
}
