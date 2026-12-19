import { UsageDoc, type Conversation, type ConversationView, type LiveState, type Submission, type UsageState } from '@earendil-works/pi-durable'
import { DEFAULT_EFFORT, Effort, reasons } from '@openhut/common/models/provider.ts'
import type { Slots } from '../plugins/models/model-slots.ts'
import { config } from '../server/platform/config.ts'
import { gatewayOf, type AgentCtx, type ChatEvent, type Loop } from '../core/agent.ts'
import { pluginsFor } from '../core/plugins.ts'
import { agentContext } from '../server/agents/agent-service.ts'
import { agentd, forgetStates } from '../server/platform/agentd.ts'
import { db } from '../server/platform/db.ts'
import { memoryService } from '../server/agents/memory-service.ts'
import { skillService } from '../server/agents/skill-service.ts'
import { library } from './library.ts'
import { sessions } from './sessions.ts'

const ctx = library.ctx
const SETTLED = new Set(['done', 'unanswered'])
const DESCRIBE = 'Give every terminal call and codemode script a description: one short sentence for your owner, starting with a verb, like "Run the runtime tests". It is the line they see for that step.'
const MEMORY = 'Your memory, which you keep with save_memory (openhut-memory skill):'
const SKILLS = 'Skills you saved (read one with read_skill; update, add or delete them with openhut-skills):'

type Part = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
type Block = { type: string; text?: string; thinking?: string; id?: string; name?: string; arguments?: Record<string, unknown> }

const totalTokens = (usage: UsageState) => Object.values(usage.models).reduce((sum, model) => sum + model.totalTokens, 0)

export const loop: Loop = {
  async setup({ ctx: given, browser, running, restart = true }) {
    if (config.cloud) {
      const { computeBalance, usesCloudComputer } = await import('../server/team/compute-access.ts')
      if (await usesCloudComputer(given.agent.id) && (await computeBalance()).left === 0) return 'none'
    }
    const env = envOf({ ...given, gateway: gatewayOf(given.agent.net) })
    const files = { 'box.json': `${JSON.stringify({ env: { ...env, API_SERVER_KEY: given.channelKey } })}\n`, 'env.sh': Object.entries(env).map(([name, value]) => `export ${name}=${quoted(value)}\n`).join('') }
    const { change } = await agentd.apply({ id: given.agent.id, net: given.agent.net, files, browser, running, restart })
    forgetStates()
    return change
  },

  async *chat({ agent, session, message, system, signal, id, onTokens }) {
    const row = await db.selectFrom('agent').selectAll().where('id', '=', agent.id).executeTakeFirstOrThrow()
    const full = { ...await agentContext(row), gateway: gatewayOf(row.net) }
    const gatewayAgent = { id: row.id, owner_id: row.owner_id, net: row.net, profile: row.profile }
    const known = await sessions.get({ agentId: agent.id, key: session })
    const conversation = await library.conversation({ known, agent: gatewayAgent, session })
    if (String(conversation.id) !== known) await sessions.set({ agentId: agent.id, key: session, session: String(conversation.id) })
    const model = library.model({ agentId: agent.id, token: full.token, slots: full.agent.slots })
    await conversation.configure({ model, thinkingLevel: thinkingOf(full.agent), instructions: await promptOf({ ctx: full, system }) }, ctx)

    const queue: ChatEvent[] = []
    let wake = () => {}
    const push = (event: ChatEvent) => {
      queue.push(event)
      wake()
    }
    const watch = await conversation.watch(ctx)
    const initial = watch.value.docs['pi.usage'] as UsageState | undefined
    const before = initial && totalTokens(initial)
    const seen = new Set(watch.value.entries.map((entry) => entry.id))
    const shown = { text: 0, thinking: 0 }
    const tools = new Map<string, string>()
    let submission: Submission | undefined
    watch.start(async (call) => {
      if (call.kind !== 'value') return
      void unstick({ conversation, submission, live: call.value.docs['pi.live'] as LiveState | undefined })
      for (const event of eventsOf({ live: call.value.docs['pi.live'] as LiveState | undefined, entries: call.value.entries, seen, shown, tools })) push(event)
    })
    const stop = () => { void conversation.abort(ctx).catch(() => undefined) }
    signal.addEventListener('abort', stop, { once: true })
    try {
      submission = await submit({ conversation, content: contentOf(message), requestId: id && `${session}:${id}` })
      void unstick({ conversation, submission, live: watch.value.docs['pi.live'] as LiveState | undefined })
      void submission.wait(ctx).then((settled) => {
        if (settled.status === 'done') return push({ type: 'done', finish: 'end_turn', ended: true })
        if (signal.aborted) return push({ type: 'done', finish: 'cancelled', ended: true })
        push({ type: 'error', message: reasonOf(settled) })
      }, (err: unknown) => push({ type: 'error', message: err instanceof Error ? err.message : String(err) }))
      for (;;) {
        const next = queue.shift()
        if (!next) {
          await new Promise<void>((resolve) => { wake = resolve })
          continue
        }
        const terminal = next.type === 'done' || next.type === 'error'
        if (terminal && onTokens && before !== undefined) {
          // Pi commits cumulative usage per conversation, including model calls during compaction.
          const usage = await library.harness().then((harness) => harness.snapshot(UsageDoc, conversation.id, ctx)).catch(() => undefined)
          if (usage) {
            const tokens = totalTokens(usage) - before
            if (Number.isSafeInteger(tokens) && tokens >= 0) onTokens(tokens)
          }
        }
        yield next
        if (terminal) return
      }
    } finally {
      signal.removeEventListener('abort', stop)
      await watch.stop()
    }
  },
}

function envOf(full: AgentCtx): Record<string, string> {
  const parts = pluginsFor(full.agent).map((plugin) => plugin.agent?.(full) ?? {})
  return Object.assign({ OPENHUT_GATEWAY: full.gateway, OPENHUT_AGENT_TOKEN: full.token }, ...parts.map((part) => part.secrets))
}

function quoted(value: string): string {
  return `'${value.replaceAll('\'', '\'\\\'\'')}'`
}

async function promptOf({ ctx: full, system }: { ctx: Parameters<NonNullable<ReturnType<typeof pluginsFor>[number]['agent']>>[0]; system: string }): Promise<string> {
  const prompts = pluginsFor(full.agent).flatMap((plugin) => plugin.agent?.(full).instructions?.trim() || [])
  const [remembered, learned] = await Promise.all([memoryService.entries(full.agent.id), skillService.learned(full.agent.id)])
  return [...prompts, DESCRIBE, ...remembered.length ? [`${MEMORY}\n${remembered.map((entry) => `- ${entry}`).join('\n')}`] : [], ...learned.length ? [`${SKILLS}\n${learned.join('\n')}`] : [], system.trim()].filter(Boolean).join('\n\n')
}

export function eventsOf({ live, entries, seen, shown, tools }: { live: LiveState | undefined; entries: ConversationView['entries']; seen: Set<number>; shown: { text: number; thinking: number }; tools: Map<string, string> }): ChatEvent[] {
  const events: ChatEvent[] = []
  const say = (blocks: Block[]) => {
    const text = blocks.filter((block) => block.type === 'text').map((block) => block.text ?? '').join('')
    const thinking = blocks.filter((block) => block.type === 'thinking').map((block) => block.thinking ?? '').join('')
    if (thinking.length > shown.thinking) events.push({ type: 'reasoning', delta: thinking.slice(shown.thinking) })
    if (text.length > shown.text) events.push({ type: 'text', delta: text.slice(shown.text) })
    shown.thinking = Math.max(shown.thinking, thinking.length)
    shown.text = Math.max(shown.text, text.length)
  }
  let finished = false
  for (const entry of entries) {
    if (seen.has(entry.id)) continue
    seen.add(entry.id)
    if (entry.kind !== 'pi.assistant') continue
    finished = true
    const blocks = (entry.model?.[0] as { content?: Block[] } | undefined)?.content ?? []
    say(blocks)
    for (const block of blocks.filter((each) => each.type === 'toolCall')) {
      if (!block.id || tools.has(block.id)) continue
      tools.set(block.id, 'pending')
      events.push({ type: 'tool', progress: progressOf({ block, status: 'pending' }) })
    }
    shown.text = 0
    shown.thinking = 0
  }
  const partial = live?.generation?.message as { content?: Block[] } | undefined
  if (partial?.content && !finished) say(partial.content)
  if (live?.generation?.retry) events.push({ type: 'status', text: `The model failed; trying again (${live.generation.retry.error.slice(0, 120)})` })
  for (const slot of live?.tools ?? []) {
    const status = slot.status === 'done' ? 'completed' : 'in_progress'
    if (tools.get(slot.callId) === status) continue
    tools.set(slot.callId, status)
    events.push({ type: 'tool', progress: { tool: slot.name, toolCallId: slot.callId, status } })
  }
  return events
}

function progressOf({ block, status }: { block: Block; status: string }) {
  const input = block.arguments ?? {}
  const shown = typeof input.code === 'string' ? input.code.trim().split('\n')[0] : input.command
  const label = typeof input.name === 'string' ? input.name : typeof shown === 'string' ? shown.slice(0, 200) : undefined
  return { tool: block.name, toolCallId: block.id, status, label, ...typeof input.description === 'string' && { description: input.description } }
}

function contentOf(message: object): string | Part[] {
  const content = 'content' in message ? message.content : ''
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.flatMap((part: unknown): Part[] => {
    if (typeof part !== 'object' || part === null) return []
    if ('text' in part && typeof part.text === 'string') return [{ type: 'text', text: part.text }]
    const url = 'image_url' in part && typeof part.image_url === 'object' && part.image_url !== null && 'url' in part.image_url ? String(part.image_url.url) : ''
    const image = /^data:([^;,]+);base64,(.*)$/s.exec(url)
    return image ? [{ type: 'image', mimeType: image[1]!, data: image[2]! }] : []
  })
}

export async function submit({ conversation, content, requestId }: { conversation: Conversation; content: string | Part[]; requestId: string | undefined }): Promise<Submission> {
  const first = await conversation.submit({ type: 'input', content, requestId }, ctx)
  if (!requestId || !SETTLED.has((await first.status(ctx)).status)) return first
  return conversation.submit({ type: 'input', content, requestId: `${requestId}:${Date.now()}` }, ctx)
}

export async function unstick({ conversation, submission, live }: { conversation: Conversation; submission: Submission | undefined; live: LiveState | undefined }): Promise<boolean> {
  if (!submission || live?.run) return false
  if ((await submission.status(ctx)).status !== 'queued') return false
  return conversation.submit({ type: 'continue' }, ctx).then(() => true, () => false)
}

function reasonOf(settled: { status: string; reason?: unknown }): string {
  const reason = settled.reason as { reason?: string; detail?: string } | string | undefined
  if (typeof reason === 'string') return `The agent couldn't answer: ${reason}.`
  return `The agent couldn't answer: ${[reason?.reason, reason?.detail].filter(Boolean).join(', ') || 'unknown error'}.`
}

export const thinkingOf = ({ slots, effort }: { slots: Slots; effort?: string }): Effort | 'off' => reasons(slots.primary.provider) ? Effort.safeParse(effort).data ?? DEFAULT_EFFORT : 'off'
