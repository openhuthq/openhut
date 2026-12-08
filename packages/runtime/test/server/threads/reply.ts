import type { Response } from 'light-my-request'
import { TURN } from '@openhut/common/threads/thread.ts'
import { turns } from '../../../src/server/threads/turns.ts'

export async function replyOf({ threadId, res }: { threadId: string; res: Response }): Promise<Response> {
  const turn = res.headers[TURN]
  const stream = typeof turn === 'string' ? turns.subscribe({ thread: threadId, id: turn }) : null
  if (!stream) return res
  const lines: string[] = []
  for await (const chunk of stream) lines.push(`data: ${JSON.stringify(chunk)}\n\n`)
  const body = `${lines.join('')}data: [DONE]\n\n`
  return { ...res, body, payload: body, rawPayload: Buffer.from(body), json: () => JSON.parse(body) } as Response
}
