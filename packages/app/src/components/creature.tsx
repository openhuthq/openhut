import { Avatar } from './avatar'
import { avatarImage, type AvatarState } from '@openhut/common/brand/avatars.js'
import { randomLook, type Look } from '@/lib/face'
import { cn } from '@/lib/utils'

type Props = { look?: Look; id?: string; about?: string; size?: number; label?: string; tile?: boolean; snug?: boolean; className?: string; state?: AvatarState; still?: boolean }

export function Creature({ look, id = '', size, label, tile, snug, className, state = 'idle', still }: Props) {
  const { head, color } = look ?? randomLook({ seed: id })
  const accessible = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true }
  return <span data-slot="creature" className={cn('relative grid shrink-0 place-items-center', tile && 'rounded-[24%]', className)}
    style={{ width: size ?? '100%', height: size ?? '100%', background: tile ? `color-mix(in srgb, ${color} 18%, white)` : undefined }}
    {...accessible}>
    <span className="absolute inset-0 grid place-items-center">
      <Avatar head={head} color={color} state={state} still={still} size={size && snug && !tile ? size * 1.04 : size} />
    </span>
  </span>
}

export async function avatarPng(look: Look, size = 1024, bare = false, snug = false): Promise<string> {
  return avatarImage({ ...look, size, tile: !bare, padding: snug ? 1 : 1.12 }).split(',')[1]
}
