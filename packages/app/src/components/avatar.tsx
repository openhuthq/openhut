import { useLayoutEffect, useRef } from 'react'
import { TOUCH, useMedia } from '@/lib/media'
import { mount, type AvatarState } from '@openhut/common/brand/avatars.js'

const AT_WORK: AvatarState[] = ['activity', 'thinking', 'working']

type Props = {
  head: string
  color?: string
  state?: AvatarState
  still?: boolean
  size?: number
  className?: string
  fallback?: string
}

export function Avatar({ head, color, state = 'idle', still: fixed, size, className, fallback }: Props) {
  const touch = useMedia(TOUCH)
  const still = fixed || (touch && !AT_WORK.includes(state))
  const host = useRef<HTMLSpanElement>(null)
  const avatar = useRef<ReturnType<typeof mount> | null>(null)
  useLayoutEffect(() => {
    const node = host.current!
    const frame = node.parentElement!
    const measure = () => Math.max(1, Math.round(size ?? frame.clientWidth))
    const instance = mount(node, { head, color, size: measure(), follow: !still, still })
    avatar.current = instance
    const observer = size ? null : new ResizeObserver(() => instance.set({ size: measure() }))
    observer?.observe(frame)
    return () => {
      observer?.disconnect()
      instance.destroy()
      avatar.current = null
    }
  }, [head, color, still, size])
  useLayoutEffect(() => { avatar.current?.set({ state }) }, [head, color, still, size, state])

  return <span ref={host} className={className} aria-hidden="true" style={{ display: 'inline-block', width: size, height: size }}
    onPointerEnter={() => { if (!still && state === 'idle') avatar.current?.poke() }}>
    {fallback && <img src={fallback} alt="" width={size} height={size} />}
  </span>
}
