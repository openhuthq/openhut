import type { Readable, Writable } from 'node:stream'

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
export type Pull = { done: number; total: number; unit: 'layers' }
export type Exec = { stdin: Writable | null; stdout: Readable; exit: Promise<number>; kill: () => void }
export type Sandboxes = {
  name: 'docker' | 'memory'
  ready(): Promise<{ ok: boolean; reason?: string }>
  health(image: string): Promise<{ imageReady: boolean; gvisor?: boolean }>
  create(spec: SandboxSpec): Promise<void>
  start(id: string): Promise<void>
  stop(req: { id: string; seconds: number }): Promise<void>
  pause(id: string): Promise<void>
  unpause(id: string): Promise<void>
  processes(id: string): Promise<string[]>
  remove(id: string): Promise<void>
  exec(req: { id: string; command: string[]; stdin?: boolean }): Promise<Exec>
  run(req: { spec: SandboxSpec; command: string[] }): Promise<{ code: number; stdout: string }>
  list(): Promise<SandboxState[]>
  progress(): Promise<Pull | null>
}
