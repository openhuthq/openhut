import type { AvatarState } from '@openhut/common/brand/avatars.js'
import type { ReactNode } from 'react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Creature, avatarPng } from '@/components/creature'
import { parseLook, randomLook, type Look } from '@/lib/face'
import { squarePicture } from '@/lib/picture'
import { cn } from '@/lib/utils'
import { Tooltip } from '@/components/ui/tooltip'

const KEY = 'openhut.face.'

type Faced = Pick<Bot, 'id' | 'instructions'> & { face?: string | null }

export function lookOf(bot: Faced): Look {
  return parsed(bot.face) ?? parsed(localFace(bot.id)) ?? randomLook({ seed: bot.id, about: bot.instructions })
}

export function photoOf(face: string | null | undefined): string | null {
  return face?.startsWith('data:image/') ? face : null
}

export function localFace(botId: string): string | null {
  try {
    const text = localStorage.getItem(KEY + botId)
    return parsed(text) ? text : null
  } catch {
    return null
  }
}

function parsed(text: string | null | undefined): Look | null {
  try {
    return text && !photoOf(text) ? parseLook(JSON.parse(text)) : null
  } catch {
    return null
  }
}

export async function slackIcon(bot: Faced, size = 512): Promise<string> {
  const photo = photoOf(bot.face)
  if (!photo) return avatarPng(lookOf(bot), size === 512 ? 1024 : size)
  return (await squarePicture({ source: photo, size, type: 'image/png' })).split(',')[1]
}

export function Face({ bot, size, tile, snug, label, className, state, still }: { bot: Faced; state?: AvatarState; still?: boolean; size: number; tile?: boolean; snug?: boolean; label?: string; className?: string }) {
  const photo = photoOf(bot.face)
  if (photo) return <img src={photo} width={size} height={size} alt={label ?? ''} className={cn('block shrink-0 rounded-[24%] object-cover', className)} />
  return <Creature state={state} still={still} look={lookOf(bot)} size={size} tile={tile} snug={snug} label={label} className={className} />
}

export type StackFace = { key: string; name: string; face: ReactNode }

export function FaceStack({ faces, size, max = Infinity, overlap = false, ring = false, label, className }: { faces: StackFace[]; size: number; max?: number; overlap?: boolean; ring?: boolean; label?: string; className?: string }) {
  const shown = faces.length > max ? faces.slice(0, max - 1) : faces
  const more = faces.length - shown.length
  return <span {...label && { role: 'img', 'aria-label': label, title: label }} className={cn('flex shrink-0 items-center', !overlap && 'gap-1', className)}>
    {shown.map((each, index) => {
      const face = <span key={each.key} className={cn('relative flex', overlap && index > 0 && '-ml-1', ring && 'rounded-full bg-card shadow-[0_0_0_2px_var(--card)]')} style={overlap ? { zIndex: shown.length - index } : undefined}>{each.face}</span>
      return label ? face : <Tooltip key={each.key} label={each.name}>{face}</Tooltip>
    })}
    {more > 0 && (overlap
      ? <span className="ml-0.5 text-xs text-mute tabular-nums">+{more}</span>
      : <span className="grid place-items-center rounded-full bg-soft text-[10.5px] font-semibold text-body" style={{ width: size, height: size }}>+{more}</span>)}
  </span>
}

export function BotFaces({ bots, size, className }: { bots: (Faced & Pick<Bot, 'name'>)[]; size: number; className?: string }) {
  return <FaceStack size={size} className={className} faces={bots.map((bot) => ({ key: bot.id, name: bot.name, face: <Face bot={bot} size={size} label={bot.name} /> }))} />
}
