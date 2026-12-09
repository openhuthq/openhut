import type { Conversation, ConversationView, LiveState, Submission } from '@earendil-works/pi-durable'
import { gatewayOf, type ChatEvent, type Harness } from '../../core/agent.ts'
import { pluginsFor } from '../../core/plugins.ts'
import { agentContext } from '../../server/agents/agent-service.ts'
import { db } from '../../server/platform/db.ts'
import { acpSessions } from '../acp-sessions.ts'
import { claudeCode } from '../claude-code/index.ts'
import { DESCRIBE } from '../claude-code/settings.ts'
import { HARNESS, library } from './library.ts'

const ctx = library.ctx
const SETTLED = new Set(['done', 'unanswered'])
const MEMORY = 'Your memory, which you keep with save_memory or by editing ~/memories/MEMORY.md:'

type Part = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
type Block = { type: string; text?: string; thinking?: string; id?: string; name?: string; arguments?: Record<string, unknown> }

export const pi: Harness = {
  id: HARNESS,

  setup: (x) => claudeCode.setup(x),

  async *chat({ agent, session, message, system, signal, id }) {
    const row = await db.selectFrom('agent').selectAll().where('id', '=', agent.id).executeTakeFirstOrThrow()
    const full = { ...await agentContext(row), gateway: gatewayOf(row.net) }
    const gatewayAgent = { id: row.id, owner_id: row.owner_id, net: row.net, harness: row.harness, profile: row.profile }
    const known = await acpSessions.get({ agentId: agent.id, harness: HARNESS, key: session })
    const conversation = await library.conversation({ known, agent: gatewayAgent, session })
    if (String(conversation.id) !== known) await acpSessions.set({ agentId: agent.id, harness: HARNESS, key: session, session: String(conversation.id) })
    const model = library.model({ agentId: agent.id, token: full.token, slots: full.agent.slots })
    await conversation.configure({ model, instructions: await promptOf({ ctx: full, system }) }, ctx)

    const queue: ChatEvent[] = []
    let wake = () => {}
    const push = (event: ChatEvent) => {
      queue.push(event)
      wake()
    }
    const watch = await conversation.watch(ctx)
    const seen = new Set(watch.value.entries.map((entry) => entry.id))
    const shown = { text: 0, thinking: 0 }
    const tools = new Map<string, string>()
    let submission: Submission | undefined
    watch.start(async (call) => {
      if (call.kind !== 'value') return
      for (const event of eventsOf({ live: call.value.docs['pi.live'] as LiveState | undefined, entries: call.value.entries, seen, shown, tools })) push(event)
    })
    const stop = () => { void conversation.abort(ctx).catch(() => undefined) }
    signal.addEventListener('abort', stop, { once: true })
    try {
      submission = await submit({ conversation, content: contentOf(message), requestId: id && `${session}:${id}` })
      void submission.wait(ctx).then((settled) => {
        if (settled.status === 'done') return push({ type: 'done', finish: 'end_turn', ended: true })
        if (signal.aborted) return push({ type: 'done', finish: 'cancelled', ended: true })
        push({ type: 'error', message: reasonOf(settled), lost: false })
      }, (err: unknown) => push({ type: 'error', message: err instanceof Error ? err.message : String(err), lost: false }))
      for (;;) {
        const next = queue.shift()
        if (!next) {
          await new Promise<void>((resolve) => { wake = resolve })
          continue
        }
        yield next
        if (next.type === 'done' || next.type === 'error') return
      }
    } finally {
      signal.removeEventListener('abort', stop)
      await watch.stop()
    }
  },

  async stopRun({ agent }) {
    const rows = await db.selectFrom('acp_session').select('session').where('agent_id', '=', agent.id).where('harness', '=', HARNESS).execute()
    const harness = await library.harness()
    for (const { session } of rows) await (await harness.conversation(Number(session) as never, ctx))?.abort(ctx)
  },
}

async function promptOf({ ctx: full, system }: { ctx: Parameters<NonNullable<ReturnType<typeof pluginsFor>[number]['agent']>>[0]; system: string }): Promise<string> {
  const prompts = pluginsFor(full.agent).flatMap((plugin) => plugin.agent?.(full).instructions?.trim() || [])
  const memory = await db.selectFrom('agent_memory').select(['target', 'body']).where('agent_id', '=', full.agent.id).where('body', 'is not', null).execute()
  const remembered = memory.map((row) => row.body?.trim()).filter(Boolean)
  return [...prompts, DESCRIBE.replace('Bash and Task', 'terminal'), ...remembered.length ? [`${MEMORY}\n${remembered.join('\n\n')}`] : [], system.trim()].filter(Boolean).join('\n\n')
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
  const label = typeof input.name === 'string' ? input.name : typeof input.command === 'string' ? input.command.slice(0, 200) : undefined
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

function reasonOf(settled: { status: string; reason?: unknown }): string {
  const reason = settled.reason as { reason?: string; detail?: string } | string | undefined
  if (typeof reason === 'string') return `The agent couldn't answer: ${reason}.`
  return `The agent couldn't answer: ${[reason?.reason, reason?.detail].filter(Boolean).join(', ') || 'unknown error'}.`
}
