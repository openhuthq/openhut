import type { Coder } from '@openhut/common/bots/coder.ts'
import { pathOf, refOf, removable } from './content.ts'
import { loop } from '../loop/index.ts'
import type { Slots } from '../plugins/models/model-slots.ts'
import { agentd, containerStates, forgetStates, type Change } from '../computers/runtime.ts'
import { computers } from '../computers/computers.ts'
import { config } from '../server/platform/config.ts'
import { botSubnet } from '../server/platform/network.ts'

export type BotCtx = {
  agent: { id: string; name: string; instructions: string; soul?: string; effort?: string; slots: Slots; net: number; computer_id: string | null; code_execution: boolean; web_browser: boolean; coders: string[]; profile?: string | null }
  gateway: string
  token: string
  channelKey: string
  connections: { name: string; kind: string }[]
  secrets: { name: string; hosts: string[]; placement?: 'header' | 'body' }[]
}

export type BotPart = {
  instructions?: string
  secrets?: Record<string, string>
}

export type ContentKind = 'instructions' | 'skill' | 'file' | 'upload' | 'cache'
export type ContentRef = { kind: ContentKind; name: string }
export type ChatEvent = { type: 'text'; delta: string } | { type: 'again' } | { type: 'reasoning'; delta: string } | { type: 'tool'; progress: unknown } | { type: 'status'; text: string; tool?: string; label?: string; coder?: Coder } | { type: 'taken'; id: string } | { type: 'error'; message: string } | { type: 'done'; finish: string | null | undefined; ended: boolean }
export type BotStatus = 'running' | 'exited' | 'created'

type Setup = { ctx: Omit<BotCtx, 'gateway'>; running: boolean; restart?: boolean }
type Chat = { agent: { id: string; name: string; net: number; channel_key: string }; session: string; message: object; system: string; signal: AbortSignal; webSearch?: boolean; id?: string; from?: string; onTokens?: (tokens: number) => void }
type Steer = { agent: { id: string }; session: string; id: string; message: object }

export type Loop = {
  setup(x: Setup): Promise<Change>
  chat(x: Chat): AsyncGenerator<ChatEvent>
  steer(x: Steer): boolean
}

export type AutonomousBot = {
  setup(x: Setup): Promise<Change>
  stop(id: string): Promise<void>
  remove(id: string, opts?: { keep?: boolean }): Promise<void>
  status(): Promise<Record<string, string> | undefined>
  chat(x: Chat): AsyncGenerator<ChatEvent>
  steer(x: Steer): boolean
  content: {
    list(id: string): Promise<{ items: { name: string; head: string }[]; bundled: string }>
    read(id: string, ref: ContentRef): Promise<Buffer | null>
    write(x: { id: string; ref: ContentRef; body: Buffer | string; create?: boolean }): Promise<ContentRef>
    remove(id: string, refs: ContentRef[]): Promise<ContentRef[]>
    stat(id: string, refs: ContentRef[]): Promise<{ ref: ContentRef; size: number }[]>
  }
}

export function gatewayOf(bot: { net: number; computer_id: string | null }): string {
  const address = computers.address(bot)
  return address ? `${address}/gateway` : `http://${botSubnet(bot.net)}.1:${config.gatewayPort}`
}

export const bot: AutonomousBot = {
  setup: (x) => loop.setup(x),

  chat: (x) => loop.chat(x),

  steer: (x) => loop.steer(x),

  async stop(id) {
    await agentd.stop({ id })
    forgetStates()
  },

  async remove(id, { keep = false } = {}) {
    await agentd.remove({ id, trash: keep })
    forgetStates()
  },

  status: () => containerStates(),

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
}
