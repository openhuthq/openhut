import type { Readable, Writable } from 'node:stream'

export class DiskTooSmall extends Error {}
export class NoStartsLeft extends Error {}

export type Mount = { host: string; guest: string; readOnly: boolean }
export type ComputerSpec = {
  id: string
  image: string
  cpus: number
  memoryMib: number
  user: string
  entrypoint: string
  command: string[]
  env: Record<string, string>
  mounts: Mount[]
  tmpfs: { guest: string; sizeMib: number }[]
  labels: Record<string, string>
  net?: number
}
export type ComputerState = { id: string; running: boolean; paused: boolean; startedAt?: string; labels: Record<string, string> }
export type Exec = { stdin: Writable | null; stdout: Readable; exit: Promise<number>; kill: () => void }
export type Wanted = 'running' | 'paused' | 'stopped'
export type BotFile = { path: string; size: number }
export type BotFiles = {
  skills(id: string): Promise<{ skills: { path: string; head: string }[]; bundled: string }>
  read(req: { id: string; path: string }): Promise<Buffer | null>
  write(req: { id: string; path: string; body: Buffer; create: boolean }): Promise<string>
  stat(req: { id: string; paths: string[] }): Promise<BotFile[]>
  delete(req: { id: string; paths: string[] }): Promise<string[]>
}
export type Computers = {
  name: 'docker' | 'podman' | 'memory' | 'boat'
  ready(): Promise<{ ok: boolean; reason?: string }>
  health(image: string): Promise<{ imageReady: boolean; gvisor?: boolean }>
  create(spec: ComputerSpec): Promise<void>
  set(id: string, state: Wanted, seconds?: number): Promise<void>
  remove(id: string): Promise<void>
  exec(req: { id: string; command: string[]; stdin?: boolean }): Promise<Exec>
  run(req: { spec: ComputerSpec; command: string[]; input?: string }): Promise<{ code: number; stdout: string }>
  list(): Promise<ComputerState[]>
  files: BotFiles
  hasBrowser(): boolean
  browserEvents(id: string): Promise<Exec>
  restoreFirewall?(): Promise<void>
  address?(id: string): Promise<string | undefined>
  expose?(id: string, port: number): Promise<string>
  cost?(id: string): Promise<{ usd: number; seconds?: number; box?: string }>
  sync?(id: string): Promise<void>
}
