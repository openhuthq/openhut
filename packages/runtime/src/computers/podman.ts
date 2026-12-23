import { statSync } from 'node:fs'
import { config } from '../config.ts'
import { cli } from '../util.ts'
import type { Computers } from './computer.ts'
import { createArgs, docker, freshNetwork, ignoreMissing, imageReady } from './docker.ts'

const FENCE_FRESH_MS = 180_000

// A computer someone connected: Podman without admin rights. The pod carries the limits, because gVisor can't set them there itself.
export const podman: Computers = {
  ...docker,
  name: 'podman',

  async ready() {
    const at = statSync(config.fence, { throwIfNoEntry: false })?.mtimeMs ?? 0
    return Date.now() - at < FENCE_FRESH_MS ? { ok: true } : { ok: false, reason: 'the network fence is off' }
  },

  async health(image) {
    return { imageReady: await imageReady(image), gvisor: await cli('info', '--format', '{{.Host.OCIRuntime.Name}}') === 'openhut-runsc' }
  },

  async create(spec) {
    if (spec.net === undefined) throw new Error('a bot container needs its network number')
    await dropPod(spec.id)
    await freshNetwork({ id: spec.id, net: spec.net, options: ['--opt', 'isolate=true'] })
    await cli('pod', 'create', '--name', podOf(spec.id), '--infra=false', '--memory', `${spec.memoryMib}m`, '--memory-swap', `${spec.memoryMib}m`, '--cpus', String(spec.cpus))
    const [create, ...rest] = createArgs({ spec, gvisor: false })
    await cli(create!, '--pod', podOf(spec.id), ...rest)
  },

  async remove(id) {
    await dropPod(id)
    await cli('network', 'rm', `ag-${id}`).catch(ignoreMissing)
  },

  hasBrowser: () => false,

  // Root on the computer owns the fence and puts it back each minute. Without a fresh mark the watchdog stops the bots.
  async restoreFirewall() {},
}

const podOf = (id: string): string => `pod-${id}`

async function dropPod(id: string): Promise<void> {
  await cli('pod', 'rm', '-f', '-t', '5', podOf(id)).catch(ignoreMissing)
}
