import { PassThrough } from 'node:stream'
import { hostFiles } from '../files/files.ts'
import type { Exec, Computers, ComputerSpec } from './computer.ts'

export const inMemory = new Map<string, { spec: ComputerSpec; running: boolean; paused?: boolean; startedAt?: string; processes?: string[] }>()

export const memory: Computers = {
  name: 'memory',

  async ready() {
    return { ok: true }
  },

  async health() {
    return { imageReady: true, gvisor: false }
  },

  async create(spec) {
    inMemory.set(spec.id, { spec, running: false })
  },

  async set(id, state) {
    const computer = found(id)
    if (state === 'running' && !computer.running) computer.startedAt = new Date().toISOString()
    Object.assign(computer, { running: state === 'running' || (state === 'paused' && computer.running), paused: state === 'paused' && computer.running })
  },

  async processes(id) {
    return found(id).processes ?? []
  },

  async remove(id) {
    inMemory.delete(id)
  },

  async exec({ id, stdin = false }): Promise<Exec> {
    if (!found(id).running) throw new Error(`ag-${id} is not running`)
    const stdout = new PassThrough()
    const input = stdin ? new PassThrough() : null
    let code = 0
    const exit = new Promise<number>((resolve) => stdout.on('finish', () => resolve(code)))
    const end = () => {
      if (!stdout.writableEnded) stdout.end()
    }
    if (input) input.on('end', end).resume()
    else end()
    return {
      stdin: input, stdout, exit, kill: () => {
        code = 137
        end()
      },
    }
  },

  async run() {
    return { code: 0, stdout: '' }
  },

  async list() {
    return [...inMemory.values()].map(({ spec, running, paused = false, startedAt }) => ({ id: spec.id, running, paused, startedAt, labels: spec.labels }))
  },

  files: hostFiles((req) => memory.run(req)),

  hasBrowser: () => true,

  browserEvents: (id) => memory.exec({ id, command: [], stdin: true }),
}

function found(id: string) {
  const computer = inMemory.get(id)
  if (!computer) throw new Error(`No such container: ag-${id}`)
  return computer
}
