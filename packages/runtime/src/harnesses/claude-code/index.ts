import { Readable, Writable } from 'node:stream'
import { ndJsonStream, type ContentBlock } from '@agentclientprotocol/sdk'
import { AGENT_HOME } from '@openhut/common/threads/thread.ts'
import { gatewayOf, type Harness } from '../../core/agent.ts'
import { APP_PLATFORM } from '../../core/plugin.ts'
import { agentd, forgetStates } from '../../server/platform/agentd.ts'
import { forward } from '../../server/relay/forward.ts'
import { db } from '../../server/platform/db.ts'
import { agentToken } from '../../server/platform/secrets.ts'
import { acpTurn } from '../acp.ts'
import { acpSessions } from '../acp-sessions.ts'
import { instructions, settings } from './settings.ts'

const DATA_URL = /^data:([^;,]+);base64,(.*)$/s

export const claudeCode: Harness = {
  id: 'claude-code',

  async setup({ ctx, on, browser, running, restart = true }) {
    const full = { ...ctx, gateway: gatewayOf(ctx.agent.net) }
    const files = { 'settings.json': settings(full), 'CLAUDE.md': instructions(full) }
    const { change } = await agentd.apply({ id: ctx.agent.id, harness: 'claude-code', on, net: ctx.agent.net, files, browser, running, restart })
    forgetStates()
    return change
  },

  async *chat({ agent, session, message, system, signal }) {
    const { token_epoch: epoch } = await db.selectFrom('agent').select('token_epoch').where('id', '=', agent.id).executeTakeFirstOrThrow()
    const token = agentToken({ id: agent.id, epoch })
    const known = await acpSessions.get({ agentId: agent.id, harness: 'claude-code', key: session })
    yield* acpTurn({
      open: () => pipeOf({ agent, signal }),
      cwd: AGENT_HOME,
      mcpServers: [openhutMcp({ net: agent.net, token, session })],
      system,
      session: known,
      prompt: promptOf(message),
      signal,
      started: (id) => acpSessions.set({ agentId: agent.id, harness: 'claude-code', key: session, session: id }),
    })
  },
}

export function openhutMcp({ net, token, session }: { net: number; token: string; session: string }) {
  const origin = JSON.stringify({ platform: APP_PLATFORM, chat_id: session })
  return { type: 'http' as const, name: 'openhut', url: `${gatewayOf(net)}/api/v1/mcp`, headers: [{ name: 'Authorization', value: `Agent ${token}` }, { name: 'X-OpenHut-Origin', value: origin }] }
}

export async function pipeOf({ agent, signal }: { agent: { id: string; net: number; channel_key: string }; signal: AbortSignal }) {
  const sock = await forward.acp({ agent, signal })
  return { stream: ndJsonStream(Writable.toWeb(sock), Readable.toWeb(sock) as ReadableStream<Uint8Array>), close: () => sock.destroy() }
}

export function promptOf(message: object): ContentBlock[] {
  const content = 'content' in message ? message.content : ''
  if (typeof content === 'string') return [{ type: 'text', text: content }]
  if (!Array.isArray(content)) return []
  return content.flatMap((part: unknown): ContentBlock[] => {
    if (typeof part !== 'object' || part === null) return []
    if ('text' in part && typeof part.text === 'string') return [{ type: 'text', text: part.text }]
    const url = 'image_url' in part && typeof part.image_url === 'object' && part.image_url !== null && 'url' in part.image_url ? String(part.image_url.url) : ''
    const image = DATA_URL.exec(url)
    return image ? [{ type: 'image', mimeType: image[1], data: image[2] }] : []
  })
}
