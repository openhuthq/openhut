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

export function Face({ agent, size, tile, label, className }: { agent: Faced; size: number; tile?: boolean; label?: string; className?: string }) {
  const photo = photoOf(agent.face)
  if (photo) return <img src={photo} width={size} height={size} alt={label ?? ''} className={cn('block shrink-0 rounded-[24%] object-cover', className)} />
  return <Creature look={lookOf(agent)} size={size} tile={tile} label={label} className={className} />
}

// Every group of agent faces in the app: side by side, none hidden, each names its agent on hover.
export function AgentFaces({ agents, size, className }: { agents: (Faced & Pick<Agent, 'name'>)[]; size: number; className?: string }) {
  return <span className={cn('flex shrink-0 items-center gap-1', className)}>
    {agents.map((agent) => <Tooltip key={agent.id} label={agent.name}><span className="flex cursor-default"><Face agent={agent} size={size} label={agent.name} /></span></Tooltip>)}
  </span>
}
