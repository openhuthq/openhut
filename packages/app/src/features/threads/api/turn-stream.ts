import { stream } from '@durable-streams/client'
import { DefaultChatTransport, type UIMessage, type UIMessageChunk } from 'ai'
import type { TurnStatus } from '@openhut/common/threads/thread.ts'
import { openhut } from '@/lib/openhut'
import { threadPath } from '@/db/threads'

const POLL_TIMEOUT_MS = 30_000
export const QUIET: TurnStatus = { text: '' }

async function readTurn({ threadId, turnId, offset = -1, signal }: { threadId: string; turnId: string; offset?: number; signal?: AbortSignal }): Promise<ReadableStream<UIMessageChunk>> {
  const res = await stream<UIMessageChunk>({
    url: new URL(`${threadPath(threadId)}/turns/${encodeURIComponent(turnId)}`, location.origin).toString(),
    offset: String(offset),
    live: 'long-poll',
    json: true,
    warnOnHttp: false,
    signal,
    fetch: (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      return openhut.fetch({ path: `${url.pathname}${url.search}`, init: { ...init, signal: AbortSignal.any([...init?.signal ? [init.signal] : [], AbortSignal.timeout(POLL_TIMEOUT_MS)]) } })
    },
  })
  return res.jsonStream().pipeThrough(withDoing())
}

// What the bot does now is kept in the message itself. On its own it shows up to 50 ms before the step or the words it came with, and the live
// line says "Thinking" for a blink.
function withDoing(): TransformStream<UIMessageChunk, UIMessageChunk> {
  let started = false
  return new TransformStream({
    transform: (chunk, controller) => {
      started ||= chunk.type === 'start'
      controller.enqueue(started && chunk.type === 'data-status' ? { type: 'message-metadata', messageMetadata: { doing: [chunk.data] } } : chunk)
    },
  })
}

export const doingOf = ({ metadata }: UIMessage): TurnStatus => (metadata as { doing?: TurnStatus[] } | undefined)?.doing?.[0] ?? QUIET

export class TurnTransport<M extends UIMessage> extends DefaultChatTransport<M> {
  private readonly threadId: string
  private readonly activeTurn: () => string | null

  constructor({ threadId, activeTurn }: { threadId: string; activeTurn: () => string | null }) {
    super()
    this.threadId = threadId
    this.activeTurn = activeTurn
  }

  override async reconnectToStream({ abortSignal }: { abortSignal?: AbortSignal }): Promise<ReadableStream<UIMessageChunk> | null> {
    const turnId = this.activeTurn()
    return turnId ? readTurn({ threadId: this.threadId, turnId, signal: abortSignal }) : null
  }
}
