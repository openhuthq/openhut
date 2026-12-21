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

export function scrollTopActive() {
  const target = [...document.querySelectorAll<HTMLElement>('[data-scroll-root], nav, [role=dialog] .overflow-y-auto, [aria-live]')]
    .filter((node) => !node.closest('[inert], [aria-hidden=true]') && node.scrollHeight > node.clientHeight && node.scrollTop > 0)
    .at(-1)
  target?.scrollTo({ top: 0, behavior: 'smooth' })
}
