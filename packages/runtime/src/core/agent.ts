import { pathOf, refOf, removable } from './content.ts'
import { loop } from '../loop/index.ts'
import type { Slots } from '../server/models/model-slots.ts'
import { agentd, containerStates, forgetStates, liveBrowser, type Change, type Stream } from '../server/platform/agentd.ts'
import { config } from '../server/platform/config.ts'
import { agentSubnet } from '../server/platform/network.ts'

export type AgentCtx = {
  agent: { id: string; name: string; instructions: string; slots: Slots; net: number; code_execution: boolean; web_browser: boolean; profile?: string | null }
  gateway: string
  token: string
  channelKey: string
  connections: { name: string; kind: string }[]
  secrets: { name: string; hosts: string[] }[]
}

export type AgentPart = {
  instructions?: string
  secrets?: Record<string, string>
}

export type ContentKind = 'instructions' | 'memory' | 'skill' | 'file' | 'upload' | 'cache'
export type ContentRef = { kind: ContentKind; name: string }
export type ChatEvent = { type: 'text'; delta: string } | { type: 'reasoning'; delta: string } | { type: 'tool'; progress: unknown } | { type: 'status'; text: string } | { type: 'error'; message: string } | { type: 'done'; finish: string | null | undefined; ended: boolean }
export type AgentStatus = 'running' | 'exited' | 'created'

type Setup = { ctx: Omit<AgentCtx, 'gateway'>; on?: string; browser: boolean; running: boolean; restart?: boolean }
type Chat = { agent: { id: string; name: string; net: number; channel_key: string }; session: string; message: object; system: string; signal: AbortSignal; id?: string }

export type Loop = {
  setup(x: Setup): Promise<Change>
  chat(x: Chat): AsyncGenerator<ChatEvent>
}

export type AutonomousAgent = {
  setup(x: Setup): Promise<Change>
  stop(id: string, opts?: { on?: string }): Promise<void>
  remove(id: string, opts?: { on?: string; keep?: boolean }): Promise<void>
  status(opts?: { on?: string }): Promise<Record<string, string> | undefined>
  chat(x: Chat): AsyncGenerator<ChatEvent>
  content: {
    list(id: string): Promise<{ items: { name: string; head: string }[]; bundled: string }>
    read(id: string, ref: ContentRef): Promise<Buffer | null>
    write(x: { id: string; ref: ContentRef; body: Buffer | string; create?: boolean }): Promise<ContentRef>
    remove(id: string, refs: ContentRef[]): Promise<ContentRef[]>
    stat(id: string, refs: ContentRef[]): Promise<{ ref: ContentRef; size: number }[]>
  }
  attach(x: { id: string; fps?: number; onLine: (line: string) => void; onEnd: () => void }): Stream
}

export const gatewayOf = (net: number): string => config.cloud ? `${config.cloud}/gateway` : `http://${agentSubnet(net)}.1:${config.gatewayPort}`

export const agent: AutonomousAgent = {
  setup: (x) => loop.setup(x),

  chat: (x) => loop.chat(x),


  async stop(id, { on } = {}) {
    await agentd.stop({ id, on })
    forgetStates()
  },

  async remove(id, { on, keep = false } = {}) {
    await agentd.remove({ id, on, trash: keep })
    forgetStates()
  },

  status: ({ on } = {}) => on ? agentd.ps({ on }).then((reply) => reply.states) : containerStates(),

  content: {
    async list(id) {
      const { skills, bundled } = await agentd.skills({ id })
      return { items: skills.map(({ path, head }) => ({ name: path, head })), bundled }
    },
    read: (id, ref) => agentd.read({ id, path: pathOf(ref) }),
    async write({ id, ref, body, create }) {
      const { path } = await agentd.write({ id, path: pathOf(ref), body, create })
      return refOf(path)
    },
    async remove(id, refs) {
      const { removed } = await agentd.delete({ id, paths: refs.map(removable) })
      return removed.map(refOf)
    },
    async stat(id, refs) {
      const { files } = await agentd.stat({ id, paths: refs.map(pathOf) })
      return files.map(({ path, size }) => ({ ref: refOf(path), size }))
    },
  },

  attach: ({ id, fps = 30, onLine, onEnd }) => liveBrowser({ id, fps, onLine, onEnd }),
}
