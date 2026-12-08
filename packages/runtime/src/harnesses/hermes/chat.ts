import * as z from 'zod/mini'
import { WAITING } from '@openhut/common/threads/thread.ts'
import type { ChatEvent } from '../../core/agent.ts'
import { config } from '../../server/platform/config.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { unseal } from '../../server/platform/secrets.ts'
import { forward } from '../../server/relay/forward.ts'
import { listen } from '../../server/platform/events.ts'

const STARTING_STATUS = [502, 503, 504]
const POLL_MS = 1000
const LOST = new Set(['unknown_execution', 'queue_full'])
const RESTART = /restarting/i
const RESTART_TRIES = 20
const RESTART_PAUSE_MS = 3_000
const STOP_TRIES = 3
const STOP_MS = 5000
const Status = z.object({ text: z.string() })
const Run = z.object({ status: z.string() })
const Chunk = z.object({
  id: z.optional(z.string()),
  choices: z.optional(z.array(z.object({ delta: z.optional(z.object({ content: z.optional(z.nullable(z.string())), reasoning_content: z.optional(z.nullable(z.string())) })), finish_reason: z.optional(z.nullable(z.string())) }))),
  error: z.optional(z.object({ message: z.string() })),
})

export async function* chat({ agent, session, message, system, signal, tries = 0 }: { agent: { id: string; name: string; net: number; channel_key: string }; session: string; message: object; system: string; signal: AbortSignal; tries?: number }): AsyncGenerator<ChatEvent> {
  const open = new AbortController()
  let run: string | undefined
  const stop = () => void (run ? stopRun({ agent, run }) : Promise.resolve()).finally(() => open.abort(signal.reason))
  if (signal.aborted) open.abort(signal.reason)
  signal.addEventListener('abort', stop, { once: true })
  try {
    let starting = () => {}
    const startingSeen = new Promise<boolean>((resolve) => { starting = () => resolve(true) })
    const pending = call({ agent, session, message, system, signal: open.signal, onStarting: () => starting() })
    const slow = await Promise.race([pending.then(() => false, () => false), startingSeen])
    if (slow) yield { type: 'status', text: 'Thinking…' }
    const body = await pending
    if (slow) yield { type: 'status', text: '' }
    let finish: string | null | undefined
    let heard = false
    let waiting = false
    for await (const event of sseEvents({ body, signal: open.signal })) {
      if (signal.aborted) continue
      if (event?.name === 'comment') {
        if (heard || !run) continue
        const now = await queued({ agent, run })
        if (now === waiting) continue
        waiting = now
        yield { type: 'status', text: waiting ? WAITING : '' }
        continue
      }
      if (waiting) {
        waiting = false
        yield { type: 'status', text: '' }
      }
      if (!event) {
        yield { type: 'dropped' }
        return
      }
      if (event.data === '[DONE]') {
        yield { type: 'done', finish, ended: true }
        return
      }
      if (event.name === 'hermes.tool.progress') {
        heard = true
        yield { type: 'tool', progress: parseJson(event.data) }
        continue
      }
      if (event.name === 'hermes.status') {
        const status = z.safeParse(Status, parseJson(event.data)).data
        if (status?.text) yield { type: 'status', text: status.text }
        continue
      }
      const chunk = z.safeParse(Chunk, parseJson(event.data)).data
      if (!run && chunk?.id) {
        run = chunk.id
        yield { type: 'run', id: run }
      }
      if (chunk?.error && !heard && RESTART.test(chunk.error.message) && tries < RESTART_TRIES) {
        yield { type: 'status', text: 'Thinking…' }
        await new Promise((resolve) => setTimeout(resolve, RESTART_PAUSE_MS))
        yield* chat({ agent, session, message, system, signal, tries: tries + 1 })
        return
      }
      if (chunk?.error) {
        yield { type: 'error', message: chunk.error.message, lost: LOST.has(chunk.error.message) }
        return
      }
      finish = chunk?.choices?.[0]?.finish_reason ?? finish
      const thought = chunk?.choices?.[0]?.delta?.reasoning_content
      if (thought) yield { type: 'reasoning', delta: thought }
      const delta = chunk?.choices?.[0]?.delta?.content
      if (!delta) continue
      heard = true
      yield { type: 'text', delta }
    }
    signal.throwIfAborted()
    yield { type: 'done', finish, ended: false }
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

async function queued({ agent, run }: { agent: { id: string; net: number; channel_key: string }; run: string }): Promise<boolean> {
  const res = await forward.fetch({ agent, path: `/v1/runs/${encodeURIComponent(run)}`, init: {
    headers: { authorization: `Bearer ${unseal(agent.channel_key)}` }, signal: AbortSignal.timeout(STOP_MS),
  } }).catch(() => undefined)
  const found = res?.ok ? z.safeParse(Run, await res.json().catch(() => undefined)).data : await res?.body?.cancel().catch(() => undefined)
  return found?.status === 'queued'
}

export async function stopRun({ agent, run }: { agent: { id: string; net: number; channel_key: string }; run: string }): Promise<void> {
  for (let tries = 0; tries < STOP_TRIES; tries++) {
    const res = await forward.fetch({ agent, path: `/v1/runs/${encodeURIComponent(run)}/stop`, init: {
      method: 'POST', headers: { authorization: `Bearer ${unseal(agent.channel_key)}` }, signal: AbortSignal.timeout(STOP_MS),
    } }).catch(() => undefined)
    await res?.body?.cancel().catch(() => undefined)
    if (res?.status !== 404) return
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
}

const DOWN = new Map<string, number>()
const RESTARTING = /^agent\.(applying|applied|updated)$/
listen(({ name, target }) => {
  const starting = name === 'agent.health_changed' && String((target as { health?: unknown } | undefined)?.health).endsWith(':starting')
  if (target?.id && (starting || RESTARTING.test(name))) DOWN.delete(String(target.id))
})

async function call({ agent, session, message, system, signal, onStarting }: { agent: { id: string; name: string; net: number; channel_key: string }; session: string; message: object; system: string; signal: AbortSignal; onStarting: () => void }): Promise<ReadableStream<Uint8Array>> {
  const down = (DOWN.get(agent.id) ?? 0) > Date.now() - config.startWaitMs
  const until = Date.now() + (down ? 0 : config.startWaitMs)
  const ask = async (): Promise<Response> => {
    const late = new AbortController()
    const timer = setTimeout(() => late.abort(), Math.max(1, until - Date.now()))
    const res = await forward.fetch({ agent, path: '/v1/chat/completions', init: {
      method: 'POST',
      headers: { authorization: `Bearer ${unseal(agent.channel_key)}`, 'content-type': 'application/json', 'x-hermes-session-id': session },
      body: JSON.stringify({ model: 'hermes-agent', stream: true, messages: [{ role: 'system', content: system }, message] }),
      signal: AbortSignal.any([signal, late.signal]),
    } }).catch((err: unknown) => err instanceof Error ? err : new Error(String(err))).finally(() => clearTimeout(timer))
    const starting = res instanceof Error || STARTING_STATUS.includes(res.status)
    if (starting) onStarting()
    if (!starting || signal.aborted || Date.now() > until) {
      if (res instanceof Error) throw res
      return res
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
    return ask()
  }
  if (down && config.demoFailDelayMs) await new Promise((resolve) => setTimeout(resolve, config.demoFailDelayMs))
  const res = await ask().then((answer) => { DOWN.delete(agent.id); return answer }, () => { if (!signal.aborted) DOWN.set(agent.id, Date.now()); throw new HttpError(502, signal.aborted ? 'Stopped.' : `${agent.name} isn’t answering. Retry, or check it in Setup.`) })
  if (!res.ok || !res.body) throw new HttpError(502, `${agent.name} couldn’t answer. Retry, or check it in Setup.`)
  return res.body
}

async function* sseEvents({ body, signal }: { body: ReadableStream<Uint8Array>; signal: AbortSignal }): AsyncGenerator<{ name: string; data: string } | undefined> {
  const decoder = new TextDecoder()
  let buffer = ''
  const reads = body[Symbol.asyncIterator]()
  try {
    for (;;) {
      const next = await reads.next().catch((err: unknown) => {
        if (signal.aborted) throw err
        return undefined
      })
      if (!next) {
        yield undefined
        return
      }
      if (next.done) return
      buffer += decoder.decode(next.value, { stream: true }).replace(/\r\n/g, '\n')
      for (let end = buffer.indexOf('\n\n'); end >= 0; end = buffer.indexOf('\n\n')) {
        const frame = buffer.slice(0, end)
        const lines = frame.split('\n').filter((line) => !line.startsWith(':'))
        buffer = buffer.slice(end + 2)
        const name = lines.find((line) => line.startsWith('event:'))?.slice(6).trim() ?? 'message'
        const data = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n')
        if (data) yield { name, data }
        else if (!lines.length && frame.startsWith(':')) yield { name: 'comment', data: '' }
      }
    }
  } finally {
    await reads.return?.().catch(() => undefined)
  }
}

const parseJson = (text: string): unknown => { try { return JSON.parse(text) } catch { return undefined } }
