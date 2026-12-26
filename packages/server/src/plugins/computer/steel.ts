import { steelSlot } from '@openhut/runtime/steel-slot.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import type { Browsers } from './browsers.ts'

const PROFILES = '/data/browser-profiles'

type SteelReply = { id?: string; error?: string; message?: string }

export function createSteelBrowsers({ baseUrl }: { baseUrl: string }): Browsers {
  const root = baseUrl.replace(/\/$/, '')
  const slot = steelSlot()
  let current: string | undefined

  return {
    available: () => true,

    async open({ botId }) {
      await slot.acquire()
      try {
        const res = await fetch(`${root}/v1/sessions`, {
          method: 'POST',
          headers: { 'x-openhut': '1', 'content-type': 'application/json' },
          body: JSON.stringify({ userDataDir: `${PROFILES}/${botId}`, persist: true }),
          signal: AbortSignal.timeout(30_000),
        })
        const json = await res.json().catch(() => ({})) as SteelReply
        if (!res.ok || !json.id) throw new HttpError(502, json.message || json.error || `Steel answered ${res.status}.`)
        current = json.id
        return { id: json.id, cdpUrl: wsOf(root), liveUrl: `/api/bots/${encodeURIComponent(botId)}/computer/view` }
      } catch (err) {
        slot.release()
        throw err
      }
    },

    liveUrl({ session, control }) {
      const sep = session.liveUrl.includes('?') ? '&' : '?'
      return `${session.liveUrl}${sep}interactive=${control ? 'true' : 'false'}`
    },

    async close({ sessionId }) {
      if (current !== sessionId) return { seconds: 0, usd: 0 }
      current = undefined
      try {
        const res = await fetch(`${root}/v1/sessions/${encodeURIComponent(sessionId)}/release`, { method: 'POST', headers: { 'x-openhut': '1', 'content-type': 'application/json' }, signal: AbortSignal.timeout(15_000) })
        if (!res.ok && res.status !== 404) throw new HttpError(502, `Steel release answered ${res.status}.`)
      } finally {
        slot.release()
      }
      return { seconds: 0, usd: 0 }
    },
  }
}

export async function steelViewHtml({ baseUrl, interactive }: { baseUrl: string; interactive: boolean }): Promise<string> {
  const root = baseUrl.replace(/\/$/, '')
  const flag = interactive ? 'true' : 'false'
  const res = await fetch(`${root}/v1/sessions/debug?interactive=${flag}&showControls=${flag}`, { headers: { 'x-openhut': '1' }, signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new HttpError(502, `Steel live view answered ${res.status}.`)
  const html = await res.text()
  return html.replace(/const baseWsUrl = '[^']*';/, "const baseWsUrl = new URL('./cast', location.href).href.replace(/^http/, 'ws');")
}

export function steelCastUrl({ baseUrl, query }: { baseUrl: string; query?: string }): string {
  const url = new URL('/v1/sessions/cast', wsOf(baseUrl))
  if (query) url.search = query.startsWith('?') ? query : `?${query}`
  return url.toString()
}

function wsOf(baseUrl: string): string {
  const url = new URL(baseUrl)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.pathname = '/'
  url.search = ''
  return url.toString()
}
