import { stream } from '@durable-streams/client'
import { DefaultChatTransport, type UIMessage, type UIMessageChunk } from 'ai'
import { openhut } from '@/lib/openhut'
import { threadPath } from '@/db/threads'

const POLL_TIMEOUT_MS = 30_000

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
  return res.jsonStream()
}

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
