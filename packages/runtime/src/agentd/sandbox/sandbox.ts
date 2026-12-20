import type { Readable, Writable } from 'node:stream'

export class DiskTooSmall extends Error {}

export type Mount = { host: string; guest: string; readOnly: boolean }
export type SandboxSpec = {
  id: string
  image: string
  cpus: number
  memoryMib: number
  user: string
  entrypoint: string
  command: string[]
  env: Record<string, string>
  mounts: Mount[]
  tmpfs: { guest: string; sizeMib: number; readOnly?: boolean }[]
  labels: Record<string, string>
  net?: number
}
export type SandboxState = { id: string; running: boolean; paused: boolean; startedAt?: string; labels: Record<string, string> }
export type Exec = { stdin: Writable | null; stdout: Readable; exit: Promise<number>; kill: () => void }
export type Wanted = 'running' | 'paused' | 'stopped'
export type Sandboxes = {
  name: 'docker' | 'memory' | 'boat'
  ready(): Promise<{ ok: boolean; reason?: string }>
  health(image: string): Promise<{ imageReady: boolean; gvisor?: boolean }>
  create(spec: SandboxSpec): Promise<void>
  set(id: string, state: Wanted, seconds?: number): Promise<void>
  processes(id: string): Promise<string[]>
  remove(id: string): Promise<void>
  exec(req: { id: string; command: string[]; stdin?: boolean }): Promise<Exec>
  run(req: { spec: SandboxSpec; command: string[]; input?: string }): Promise<{ code: number; stdout: string }>
  list(): Promise<SandboxState[]>
  address?(id: string): Promise<string | undefined>
  expose?(id: string, port: number, inside?: boolean): Promise<string>
  cost?(id: string): Promise<{ usd: number; seconds?: number; box?: string }>
  sync?(id: string): Promise<void>
}
