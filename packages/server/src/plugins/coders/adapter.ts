import type { Coder } from '@openhut/common/bots/bot.ts'
import type { Step } from '@openhut/common/threads/progress.ts'
import type { ToolCall } from '@openhut/common/threads/thread.ts'
import type { BotCtx } from '../../core/bot.ts'

export const NOTE_CHARS = 2000

// `gateway` marks a step that went through OpenHut's own tools.
export type Call = Pick<ToolCall, 'tool' | 'label' | 'past' | 'kind' | 'input'> & { gateway?: true }
export type Note =
  | { type: 'text'; text: string }
  | { type: 'call'; id: string; call: Call; at?: number }
  | { type: 'result'; id: string; text: string; failed: boolean; at?: number }
  | { type: 'error'; text: string }
export type Status = 'working' | 'done' | 'failed'
export type Read = { notes: Note[]; status?: Status; session?: string; plan?: Step[] }
export type Json = Record<string, unknown>

export type Adapter = {
  id: Coder
  plan: string
  does: string
  npm: string
  tip?: string
  resumeEnv?: string
  newSession?: () => string
  connected: () => boolean
  env: (ctx: Pick<BotCtx, 'gateway' | 'token'>) => Record<string, string>
  line: (x: { args: string[]; session: string; resume: boolean; threadId: string }) => string
  read: (log: string) => Read
}

export const quoted = (value: string): string => `'${value.replaceAll('\'', '\'\\\'\'')}'`

export const cut = (text: string): string => text.length > NOTE_CHARS ? `${text.slice(0, NOTE_CHARS)}…` : text

export function own({ args, drop }: { args: string[]; drop: Record<string, number> }): string[] {
  const kept: string[] = []
  for (let at = 0; at < args.length; at++) {
    const [flag, value] = args[at]!.split('=', 2)
    const skip = drop[flag!]
    if (skip === undefined) kept.push(args[at]!)
    else if (value === undefined) at += skip
  }
  return kept
}

export const jsonOf = (input: Json): string => cut(JSON.stringify(input, null, 1))

export function appCall({ name, input }: { name: string; input: Json }): Call {
  const label = typeof input.description === 'string' && input.description ? input.description : undefined
  if (name !== 'call_tool') return { gateway: true, tool: name, label: name, past: name, kind: 'read', input: jsonOf(input) }
  return { gateway: true, tool: String(input.name ?? name), label: label ?? 'Use a connection', past: label ?? 'Used a connection', kind: 'other', input: jsonOf((input.arguments ?? {}) as Json) }
}

export function readLog({ log, event }: { log: string; event: (read: Read, event: Json) => void }): Read {
  const read: Read = { notes: [] }
  for (const line of log.split('\n')) {
    if (!line.startsWith('{')) continue
    let parsed: Json
    try { parsed = JSON.parse(line) as Json } catch { continue }
    event(read, parsed)
  }
  return read
}
