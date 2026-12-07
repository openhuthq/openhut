import { useSyncExternalStore } from 'react'
import * as z from 'zod/mini'
import { Agent } from '@openhut/common/agents/agent.ts'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'

export const WAKING_HEADER = 'x-openhut-waking'
const RETRY_MS = 2000
const CloudAgent = z.object({ id: z.string(), name: z.string(), profile: z._default(z.nullable(z.string()), null) })
export const Waking = z.object({ state: z.enum(['waking', 'failed']), agents: z.array(CloudAgent) })
export type Waking = z.infer<typeof Waking>
const WakingBody = z.object({ waking: Waking })

let now: Waking | null = null
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function become(next: Waking | null) {
  if (JSON.stringify(next) === JSON.stringify(now)) return
  now = next
  for (const listener of listeners) listener()
}

export const waking = (): Waking | null => now
export const onWaking = subscribe

export function useWaking(): Waking | null {
  return useSyncExternalStore(subscribe, waking, waking)
}

export async function throughWake({ send, signal }: { send: () => Promise<Response>; signal?: AbortSignal | null }): Promise<Response> {
  for (;;) {
    const response = await send()
    if (response.status !== 503 || !response.headers.has(WAKING_HEADER)) {
      become(null)
      return response
    }
    const body = z.safeParse(WakingBody, await response.clone().json().catch(() => null)).data
    become(body?.waking ?? { state: 'waking', agents: [] })
    if (body?.waking.state === 'failed') return response
    await pause({ ms: Number(response.headers.get('retry-after')) * 1000 || RETRY_MS, signal })
  }
}

function pause({ ms, signal }: { ms: number; signal?: AbortSignal | null }): Promise<void> {
  return new Promise((done, fail) => {
    if (signal?.aborted) return fail(signal.reason)
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', () => { clearTimeout(timer); fail(signal.reason) }, { once: true })
  })
}

const SAVED = 'openhut.agents'

export function keepAgents({ agents, base }: { agents: Agent[]; base: string }): void {
  try { localStorage.setItem(`${SAVED}:${base}`, JSON.stringify(agents)) } catch { return }
}

export function wakingAgents({ cloud, base }: { cloud: Waking; base: string }): Agent[] {
  const kept = z.safeParse(z.array(Agent), savedOf(base)).data
  const agents = kept?.length ? kept : cloud.agents.map(fromCloud)
  return agents.map((agent) => ({ ...agent, status: 'running', health: 'starting', healthDetail: '' }))
}

function savedOf(base: string): unknown {
  try { return JSON.parse(localStorage.getItem(`${SAVED}:${base}`) ?? 'null') } catch { return null }
}

function fromCloud({ id, name, profile }: z.infer<typeof CloudAgent>): Agent {
  const egghead = profile === EGGHEAD.profile
  return z.parse(Agent, {
    id, object: 'agent', name, profile, ownerId: '', ownerName: '', model: 'openrouter:auto', wanted: 'running', status: 'running', health: 'starting', healthDetail: '',
    summary: egghead ? EGGHEAD.summary : '', instructions: egghead ? EGGHEAD.instructions : '', face: egghead ? EGGHEAD.face : null,
    net: 0, codeExecution: false, browser: false, canEdit: false, canManage: false, shared: true, createdAt: new Date(0).toISOString(),
  })
}
