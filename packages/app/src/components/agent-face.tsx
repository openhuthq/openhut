import type { ReactNode } from 'react'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Creature, avatarPng } from '@/components/creature'
import { parseLook, randomLook, SWATCHES, type Look } from '@/lib/face'
import { squarePicture } from '@/lib/picture'
import { cn } from '@/lib/utils'
import { Tooltip } from '@/components/ui/tooltip'

const KEY = 'openhut.face.'

type Faced = Pick<Agent, 'id' | 'instructions'> & { face?: string | null }

export function lookOf(agent: Faced): Look {
  return parsed(agent.face) ?? parsed(localFace(agent.id)) ?? randomLook({ seed: agent.id, about: agent.instructions })
}

export function nameColor(agent: Faced): string {
  if (photoOf(agent.face)) return 'var(--body)'
  return `color-mix(in oklch, ${SWATCHES[lookOf(agent).body].fill} 62%, var(--ink))`
}

export function photoOf(face: string | null | undefined): string | null {
  return face?.startsWith('data:image/') ? face : null
}

export function localFace(agentId: string): string | null {
  try {
    const text = localStorage.getItem(KEY + agentId)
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

export async function slackIcon(agent: Faced, size = 512): Promise<string> {
  const photo = photoOf(agent.face)
  if (!photo) return avatarPng(lookOf(agent), size === 512 ? 1024 : size)
  return (await squarePicture({ source: photo, size, type: 'image/png' })).split(',')[1]
}

export function Face({ agent, size, tile, snug, label, className }: { agent: Faced; size: number; tile?: boolean; snug?: boolean; label?: string; className?: string }) {
  const photo = photoOf(agent.face)
  if (photo) return <img src={photo} width={size} height={size} alt={label ?? ''} className={cn('block shrink-0 rounded-[24%] object-cover', className)} />
  return <Creature look={lookOf(agent)} size={size} tile={tile} snug={snug} label={label} className={className} />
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
      ? <span className="ml-0.5 text-[12px] text-mute tabular-nums">+{more}</span>
      : <span className="grid place-items-center rounded-full bg-soft text-[10.5px] font-semibold text-body" style={{ width: size, height: size }}>+{more}</span>)}
  </span>
}

export function AgentFaces({ agents, size, className }: { agents: (Faced & Pick<Agent, 'name'>)[]; size: number; className?: string }) {
  return <FaceStack size={size} className={className} faces={agents.map((agent) => ({ key: agent.id, name: agent.name, face: <Face agent={agent} size={size} label={agent.name} /> }))} />
}
