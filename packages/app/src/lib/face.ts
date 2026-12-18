import type { AgentLive, LiveAgentBoard } from '@openhut/common/live.ts'
import type { AgentStatus } from '@openhut/common/agents/agent.ts'
import { templateHeads } from '@openhut/common/brand/catalog.ts'
import { COLORS, HEADS } from '@openhut/common/brand/avatars.js'
import { hash } from './hash.ts'

export type Look = { seed: string; head: string; color: string }

export const PICKABLE_HEADS = HEADS.filter(({ id }) => id !== 'hut')

export function lookFor(seed: string, id: string, color?: unknown): Look {
  const head = HEADS.find((item) => item.id === id) ?? HEADS[0]
  return { seed, head: head.id, color: COLORS.find((item) => item.value === color)?.value ?? head.color }
}

export function templateLook(id: string): Look {
  if (!Object.hasOwn(templateHeads, id)) throw new Error('Missing template avatar for ' + id)
  return lookFor('template_' + id, templateHeads[id])
}

export function randomLook({ seed }: { seed: string; about?: string }): Look {
  if (seed === 'egghead' || seed === 'ag_eggchief' || seed === 'chief') return lookFor(seed, 'hut')
  const template = seed.startsWith('template_') && seed.slice(9)
  if (template && Object.hasOwn(templateHeads, template)) return templateLook(template)

  return lookFor(seed, HEADS[1 + hash(seed) % (HEADS.length - 1)].id)
}

const legacyColors = ['Lagoon', 'Pearl', 'Coral', 'Peach', 'Lime', 'Mint', 'Sky', 'Rose', 'Honey', 'Lilac', 'Blueberry', 'Orchid']

export function parseLook(value: unknown): Look | null {
  if (!value || typeof value !== 'object') return null
  const saved = value as Record<string, unknown>
  if (typeof saved.seed !== 'string') return typeof saved.id === 'string' && typeof saved.about === 'string' ? randomLook({ seed: saved.id }) : null
  const seed = saved.seed
  if (typeof saved.head === 'string' && HEADS.some((h) => h.id === saved.head)) return lookFor(seed, saved.head, saved.color)
  const base = randomLook({ seed })
  if (base.head === 'hut' || seed.startsWith('template_')) return base
  const name = typeof saved.body === 'number' && Number.isInteger(saved.body) ? legacyColors[saved.body] : undefined
  return { ...base, color: COLORS.find((c) => c.name === name)?.value ?? base.color }
}

export function livePose(state: AgentLive['state']) {
  if (state === 'starting' || state === 'thinking') return 'thinking'
  if (state === 'replying') return 'working'
  return state
}

export function poseOf({ status, board, waiting = board?.activity === 'waiting' }: { status: AgentStatus; board: LiveAgentBoard | undefined; waiting?: boolean }): { pose: 'idle' | 'thinking' | 'working' | 'waiting' | 'sleep'; step?: string } {
  const active = board?.threads.find((thread) => thread.agent.state !== 'idle')?.agent
  if (active) return { pose: livePose(active.state), step: active.step }
  if ((board?.status ?? status) !== 'running') return { pose: 'sleep' }
  return { pose: waiting ? 'waiting' : 'idle' }
}
