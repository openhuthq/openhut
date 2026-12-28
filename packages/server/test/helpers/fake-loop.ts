import { mock } from 'node:test'
import { bot, type ChatEvent } from '../../src/core/bot.ts'

export type Asked = { agentId: string; session: string; text: string; content: unknown; message: object; system: string; signal: AbortSignal; id?: string; onTokens?: (tokens: number) => void }
type Answer = AsyncIterable<ChatEvent> | Promise<string | undefined> | string | undefined

export const done: ChatEvent = { type: 'done', finish: 'end_turn', ended: true }
export const say = (delta: string): ChatEvent => ({ type: 'text', delta })
export const tool = (progress: { tool: string; toolCallId: string; status: string; label?: string; description?: string }): ChatEvent => ({ type: 'tool', progress })

export function gate(): { opened: Promise<void>; open: () => void } {
  let open = () => {}
  const opened = new Promise<void>((resolve) => { open = resolve })
  return { opened, open }
}

export function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  return Array.isArray(content) ? content.map((part: { type?: string; text?: string }) => part.type === 'text' ? part.text ?? '' : '').join('') : ''
}

export const chatIn = (session: string): string | undefined => /\.(title|learn)/.test(session) ? undefined : session.split('.')[0]

// Stands in for the bot loop: `answer` gets what the turn asked and returns the reply text, or the events to stream.
export function fakeLoop(answer: (asked: Asked) => Answer) {
  return mock.method(bot, 'chat', async function* ({ agent: who, session, message, system, signal, id, onTokens }: Parameters<typeof bot.chat>[0]): AsyncGenerator<ChatEvent> {
    const content = (message as { content?: unknown }).content
    const out = answer({ agentId: who.id, session, text: textOf(content), content, message, system, signal, id, onTokens })
    const cancelled: ChatEvent = { type: 'done', finish: 'cancelled', ended: true }
    if (out && typeof out === 'object' && Symbol.asyncIterator in out) {
      for await (const event of out) {
        if (signal.aborted) return yield cancelled
        yield event
      }
      return
    }
    const reply = await out
    if (signal.aborted) return yield cancelled
    if (reply) yield say(reply)
    yield done
  })
}
