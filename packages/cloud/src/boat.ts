import { config } from './config.ts'

export type Box = { id: string; state: string; labels?: Record<string, string>; createdAt?: string; url?: string | null; dataExpiredAt?: string | null }
export const UP = ['ready', 'idle', 'running']
export const DOWN = ['archiving', 'archived']

export type Boat = {
  create(input: { from: string; labels: Record<string, string>; env: Record<string, string>; key: string }): Promise<Box & { url: string }>
  get(id: string): Promise<Box | null>
  list(label: string): Promise<Box[]>
  stop(id: string): Promise<void>
  resume(id: string): Promise<void>
  usage(id: string): Promise<number>
  remove(id: string): Promise<void>
  save(input: { box: string; name: string }): Promise<void>
  saved(prefix: string): Promise<{ name: string; createdAt: string; status: string }[]>
  unsave(name: string): Promise<void>
  limits(): Promise<{ dayUsed: number; dayLimit: number; wallet: number | null }>
  start(input: { box: string; command: string; env: Record<string, string> }): Promise<string>
  status(input: { box: string; pid: string }): Promise<{ running: boolean; exitCode: number | null }>
}

export class BoatError extends Error {
  readonly status: number
  readonly code: string
  constructor({ status, code, message }: { status: number; code: string; message: string }) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function call<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  if (!config.boatKey) throw new BoatError({ status: 503, code: 'no_key', message: 'Boat isn’t set up on this server yet.' })
  const reply = await fetch(`${config.boatApi}${path}`, {
    method, headers: { authorization: `Bearer ${config.boatKey}`, ...body !== undefined && { 'content-type': 'application/json' }, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000),
  })
  const json = await reply.json().catch(() => null) as { error?: { code?: string; message?: string } } | null
  if (!reply.ok) throw new BoatError({ status: reply.status, code: json?.error?.code ?? 'boat_error', message: json?.error?.message ?? `Boat answered ${reply.status}` })
  return json as T
}

export const boat: Boat = {
  async create({ from, labels, env, key }) {
    const { sandbox, hostedPorts } = await call<{ sandbox: Box; hostedPorts?: { url: string }[] }>('POST', '/sandboxes', {
      from, type: config.boatSize, labels, env, ttlSeconds: null, hostedPorts: [{ port: config.installPort, public: true }],
    }, { 'idempotency-key': key })
    return { ...sandbox, url: hostedPorts?.[0]?.url ?? sandbox.url ?? '' }
  },
  async get(id) {
    try {
      return (await call<{ sandbox: Box }>('GET', `/sandboxes/${id}`)).sandbox
    } catch (error) {
      if (error instanceof BoatError && error.status === 404) return null
      throw error
    }
  },
  list: async (label) => (await call<{ sandboxes: Box[] }>('GET', `/sandboxes?label=${encodeURIComponent(label)}&limit=200`)).sandboxes,
  stop: async (id) => { await call('POST', `/sandboxes/${id}/stop`, {}) },
  resume: async (id) => { await call('POST', `/sandboxes/${id}/resume`, { ttlSeconds: null }) },
  usage: async (id) => (await call<{ dollars: number }>('GET', `/sandboxes/${id}/usage`)).dollars,
  remove: async (id) => { await call('DELETE', `/sandboxes/${id}`, undefined, { 'x-ascii-confirm-delete': id }) },
  save: async ({ box, name }) => { await call('POST', '/saved-snapshots', { sandboxId: box, name }) },
  saved: async (prefix) => (await call<{ snapshots: { name: string; createdAt: string; status: string }[] }>('GET', `/saved-snapshots?namePrefix=${encodeURIComponent(prefix)}`)).snapshots,
  unsave: async (name) => { await call('DELETE', `/saved-snapshots/${encodeURIComponent(name)}`) },
  start: async ({ box, command, env }) => (await call<{ processId: string }>('POST', `/sandboxes/${box}/commands`, { command, env, user: 'root', detached: true })).processId,
  async status({ box, pid }) {
    const answer = await call<{ running: boolean; exitCode: number | null }>('GET', `/sandboxes/${box}/commands/${pid}?tailBytes=1`)
    return { running: answer.running, exitCode: answer.exitCode }
  },
  async limits() {
    const answer = await call<{ starts: { day: { limit: number; used: number } | null }; wallet?: { balanceDollars: number } }>('GET', '/limits')
    return { dayUsed: answer.starts.day?.used ?? 0, dayLimit: answer.starts.day?.limit ?? Infinity, wallet: answer.wallet?.balanceDollars ?? null }
  },
}
