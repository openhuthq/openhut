export type Role = 'owner' | 'admin' | 'member'

export type Person = { name: string; email: string; role: Role }

export type WorldAgent = { key: string; name: string; summary: string; instructions: string; model: string; running: boolean }

export type Ago = `-${number}${'m' | 'h' | 'd'}`

export type RunNote = { type: 'said' | 'text' | 'call' | 'result'; id?: string; text?: string; tool?: string; label?: string; past?: string; kind?: 'read' | 'change' | 'other'; input?: string; failed?: boolean }

export type WorldRun = { coder: 'claude' | 'codex'; title: string; status: 'working' | 'paused' | 'done' | 'failed'; plan: { text: string; state: 'done' | 'doing' | 'todo' }[]; notes: RunNote[] }

export type Said = { at: Ago; from: string; text: string; parts?: { type: `data-${string}`; id: string; data: unknown }[]; run?: WorldRun }

export type Card = { title: string; text?: string; draft?: string; actions: { label: string; reply: string; hint?: string; recommended?: boolean }[] }

export type Work = { state: 'working' | 'needs_you' | 'done'; waitingOn?: string; owner?: string; steps: [string, boolean][]; pr?: string; issue?: string }

export type WorldThread = {
  key: string
  agent: string
  title?: string
  origin?: 'app' | 'webhook' | 'routine'
  label?: string
  said: Said[]
  card?: Card
  work?: Work
  assigned?: boolean
}

export type World = { people: Person[]; agents: WorldAgent[]; threads: WorldThread[] }

export const defineWorld = (world: World): World => world

const UNITS = { m: 60_000, h: 3_600_000, d: 86_400_000 }

export const timeOf = ({ at, now }: { at: Ago; now: number }): number => now - Number(at.slice(1, -1)) * UNITS[at.slice(-1) as keyof typeof UNITS]
