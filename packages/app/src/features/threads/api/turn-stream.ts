import { stream } from '@durable-streams/client'
import { DefaultChatTransport, type HttpChatTransportInitOptions, type UIMessage, type UIMessageChunk } from 'ai'
import { TURN } from '@openhut/common/threads/thread.ts'
import { openhut } from '@/lib/openhut'
import { threadPath } from '@/features/threads/api/threads'

const POLL_TIMEOUT_MS = 30_000

export async function readTurn({ threadId, turnId, offset = -1, signal }: { threadId: string; turnId: string; offset?: number; signal?: AbortSignal }): Promise<ReadableStream<UIMessageChunk>> {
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

function opened(open: () => Promise<ReadableStream<UIMessageChunk>>): ReadableStream<UIMessageChunk> {
  let reader: ReadableStreamDefaultReader<UIMessageChunk> | undefined
  return new ReadableStream<UIMessageChunk>({
    async pull(controller) {
      reader ??= (await open()).getReader()
      const next = await reader.read()
      if (next.done) controller.close()
      else controller.enqueue(next.value)
    },
    cancel: (reason) => reader?.cancel(reason),
  })
}

export class TurnTransport<M extends UIMessage> extends DefaultChatTransport<M> {
  private readonly seen: { turn: string | null; signal?: AbortSignal | null }
  private readonly threadId: string
  private readonly activeTurn: () => string | null

  constructor({ threadId, activeTurn, fetch: given = fetch, ...options }: HttpChatTransportInitOptions<M> & { threadId: string; activeTurn: () => string | null }) {
    const seen: { turn: string | null; signal?: AbortSignal | null } = { turn: null }
    super({
      ...options,
      fetch: async (url, init) => {
        const response = await given(url, init)
        seen.turn = response.headers.get(TURN)
        seen.signal = init?.signal
        return response
      },
    })
    this.seen = seen
    this.threadId = threadId
    this.activeTurn = activeTurn
  }

  protected override processResponseStream(body: ReadableStream<Uint8Array<ArrayBufferLike>>): ReadableStream<UIMessageChunk> {
    const { turn: turnId, signal } = this.seen
    if (!turnId) return super.processResponseStream(body)
    void body.cancel()
    return opened(() => readTurn({ threadId: this.threadId, turnId, signal: signal ?? undefined }))
  }

  override async reconnectToStream({ abortSignal }: { abortSignal?: AbortSignal }): Promise<ReadableStream<UIMessageChunk> | null> {
    const turnId = this.activeTurn()
    return turnId ? readTurn({ threadId: this.threadId, turnId, signal: abortSignal }) : null
  }
}
