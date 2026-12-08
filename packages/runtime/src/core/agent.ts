import { claudeCode } from '../harnesses/claude-code/index.ts'
import { codex } from '../harnesses/codex/index.ts'
import { pathOf, refOf, removable } from './content.ts'
import { handlers, written } from '../harnesses/hermes/events.ts'
import { hermes } from '../harnesses/hermes/index.ts'
import type { GatewayAgent } from '../server/agents/agent-service.ts'
import type { Slots } from '../server/models/model-slots.ts'
import { agentd, containerStates, forgetStates, liveBrowser, type Change, type Harness as HarnessId, type Stream } from '../server/platform/agentd.ts'
import { config } from '../server/platform/config.ts'
import { db } from '../server/platform/db.ts'
import { agentSubnet } from '../server/platform/network.ts'

export type AgentCtx = {
  agent: { id: string; name: string; instructions: string; slots: Slots; net: number; code_execution: boolean; web_browser: boolean; harness?: HarnessId; profile?: string | null }
  gateway: string
  token: string
  channelKey: string
  connections: { name: string; kind: string }[]
  secrets: { name: string; hosts: string[] }[]
}

export type AgentPart = {
  instructions?: string
  secrets?: Record<string, string>
  model?: { auth?: object }
  limits?: { subagents?: { depth: number; concurrent: number } }
  native?: { hermes?: { config?: Record<string, unknown>; env?: Record<string, string> } }
  restart?: unknown
}

export type Source = { platform: string; chatId?: string; threadId?: string }
export type ContentKind = 'instructions' | 'memory' | 'skill' | 'file' | 'upload' | 'cache'
export type ContentRef = { kind: ContentKind; name: string }
export type ChatEvent = { type: 'text'; delta: string } | { type: 'reasoning'; delta: string } | { type: 'run'; id: string } | { type: 'tool'; progress: unknown } | { type: 'status'; text: string } | { type: 'error'; message: string; lost: boolean } | { type: 'dropped' } | { type: 'done'; finish: string | null | undefined; ended: boolean }
export type AgentStatus = 'running' | 'exited' | 'created'

export type AgentEvents = {
  'reply.drafted': { in: { text: string; source?: Source }; out: { text: string } }
  'subagent.started': { in: { child: string; goal: string }; out: void }
  'subagent.stopped': { in: { child: string; status: string }; out: void }
  'content.written': { in: { ref: ContentRef; by: 'person' | 'agent' }; out: void }
}
export type Handler<E extends keyof AgentEvents> = (x: { agent: GatewayAgent; event: AgentEvents[E]['in'] }) => Promise<AgentEvents[E]['out'] | undefined>

type Setup = { ctx: Omit<AgentCtx, 'gateway'>; on?: string; browser: boolean; running: boolean; restart?: boolean }
type Chat = { agent: { id: string; name: string; net: number; channel_key: string }; session: string; message: object; system: string; signal: AbortSignal }

export type Harness = {
  id: HarnessId
  setup(x: Setup): Promise<Change>
  chat(x: Chat): AsyncGenerator<ChatEvent>
  stopRun?(x: { agent: Chat['agent']; run: string }): Promise<void>
  forget?(id: string): void
}

export type AutonomousAgent = {
  setup(x: Setup): Promise<Change>
  stop(id: string, opts?: { on?: string }): Promise<void>
  remove(id: string, opts?: { on?: string; keep?: boolean }): Promise<void>
  status(opts?: { on?: string }): Promise<Record<string, string> | undefined>
  chat(x: Chat): AsyncGenerator<ChatEvent>
  stopRun(x: { agent: Chat['agent']; run: string }): Promise<void>
  content: {
    list(id: string, kind: 'skill'): Promise<{ items: { name: string; head: string }[]; bundled: string }>
    read(id: string, ref: ContentRef): Promise<Buffer | null>
    write(x: { id: string; ref: ContentRef; body: Buffer | string; by: 'person' | 'agent'; create?: boolean; replace?: boolean }): Promise<ContentRef>
    remove(id: string, refs: ContentRef[]): Promise<ContentRef[]>
    stat(id: string, refs: ContentRef[]): Promise<{ ref: ContentRef; size: number }[]>
  }
  activity(since: number): Promise<{ cost: Record<string, number> }>
  readonly on: { [E in keyof AgentEvents]: Handler<E>[] }
  attach(x: { id: string; fps?: number; onLine: (line: string) => void; onEnd: () => void }): Stream
}

const harnesses = (): Record<HarnessId, Harness> => ({ hermes, 'claude-code': claudeCode, codex })

export const agentOf = (row: { harness?: HarnessId | null }): Harness => harnesses()[row.harness ?? 'hermes']

export const gatewayOf = (net: number): string => config.cloud ? `${config.cloud}/gateway` : config.agentGateway ?? `http://${agentSubnet(net)}.1:${config.gatewayPort}`

export const agent: AutonomousAgent = {
  setup: (x) => agentOf(x.ctx.agent).setup(x),

  async *chat(x) {
    const row = await db.selectFrom('agent').select('harness').where('id', '=', x.agent.id).executeTakeFirst()
    yield* agentOf(row ?? {}).chat(x)
  },

  async stopRun(x) {
    const row = await db.selectFrom('agent').select('harness').where('id', '=', x.agent.id).executeTakeFirst()
    await agentOf(row ?? {}).stopRun?.(x)
  },

  async stop(id, { on } = {}) {
    await agentd.stop({ id, on })
    forgetStates()
  },

  async remove(id, { on, keep = false } = {}) {
    await agentd.remove({ id, on, trash: keep })
    for (const each of Object.values(harnesses())) each.forget?.(id)
    forgetStates()
  },

  status: ({ on } = {}) => on ? agentd.ps({ on }).then((reply) => reply.states) : containerStates(),

  content: {
    async list(id) {
      const { skills, bundled } = await agentd.skills({ id })
      return { items: skills.map(({ path, head }) => ({ name: path, head })), bundled }
    },
    read: (id, ref) => agentd.read({ id, path: pathOf(ref) }),
    async write({ id, ref, body, by, create, replace }) {
      const { path } = await agentd.write({ id, path: pathOf(ref), body, create, replace })
      const saved = refOf(path)
      await written({ id, ref: saved, by })
      return saved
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

  activity: async (since) => ({ cost: (await agentd.usage({ since })).usage }),

  get on() {
    return handlers()
  },

  attach: ({ id, fps = 30, onLine, onEnd }) => liveBrowser({ id, fps, onLine, onEnd }),
}
