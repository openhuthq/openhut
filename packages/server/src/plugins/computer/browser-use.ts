import { setTimeout as wait } from 'node:timers/promises'
import { HttpError } from '../../server/platform/http-error.ts'
import type { Browsers } from './browsers.ts'

const PASS_THROUGH_USD_PER_HR = 0.06

type ProfileReply = { id?: string; detail?: string; message?: string }
type BrowserReply = { id?: string; cdpUrl?: string; liveUrl?: string; browserCost?: string; proxyCost?: string; detail?: string; message?: string }

export function createBrowserUseBrowsers({ apiKey, baseUrl = 'https://api.browser-use.com/api/v4' }: { apiKey: string; baseUrl?: string }): Browsers {
  const root = baseUrl.replace(/\/$/, '')
  const started = new Map<string, number>()
  const headers = { 'content-type': 'application/json', 'X-Browser-Use-API-Key': apiKey }

  return {
    available: () => true,

    async deleteProfile(profileId) {
      const url = `${root}/profiles/${encodeURIComponent(profileId)}`
      for (let attempt = 1; ; attempt++) {
        const res = await fetch(url, { method: 'DELETE', headers, signal: AbortSignal.timeout(10_000) })
          .catch((error: unknown) => { if (attempt === 3) throw error })
        if (res?.ok || res?.status === 404) return
        if (res && (attempt === 3 || (res.status < 500 && ![409, 429].includes(res.status)))) {
          throw new HttpError(502, `Browser Use profile deletion answered ${res.status}.`)
        }
        await wait(attempt * 500)
      }
    },

    async open({ botId, profileId }) {
      let resolvedProfile = profileId
      if (!resolvedProfile) {
        const created = await fetch(`${root}/profiles`, { method: 'POST', headers, body: JSON.stringify({ name: botId }), signal: AbortSignal.timeout(15_000) })
        const profile = await created.json().catch(() => ({})) as ProfileReply
        if (!created.ok || !profile.id) throw new HttpError(502, profile.detail || profile.message || `Browser Use profile answered ${created.status}.`)
        resolvedProfile = profile.id
      }
      const res = await fetch(`${root}/browsers`, { method: 'POST', headers, body: JSON.stringify({ profileId: resolvedProfile }), signal: AbortSignal.timeout(30_000) })
      const json = await res.json().catch(() => ({})) as BrowserReply
      if (!res.ok || !json.id || !json.cdpUrl || !json.liveUrl) throw new HttpError(502, json.detail || json.message || `Browser Use answered ${res.status}.`)
      started.set(json.id, Date.now())
      return { id: json.id, cdpUrl: json.cdpUrl, liveUrl: json.liveUrl, profileId: resolvedProfile }
    },

    liveUrl({ session, control }) {
      const url = new URL(session.liveUrl)
      if (control) url.searchParams.delete('readOnly')
      else url.searchParams.set('readOnly', 'true')
      return url.toString()
    },

    async close({ sessionId }) {
      const from = started.get(sessionId)
      started.delete(sessionId)
      const res = await fetch(`${root}/browsers/${encodeURIComponent(sessionId)}`, { method: 'PATCH', headers, body: JSON.stringify({ action: 'stop' }), signal: AbortSignal.timeout(15_000) })
      if (!res.ok && res.status !== 404 && res.status !== 409) throw new HttpError(502, `Browser Use stop answered ${res.status}.`)
      const json = res.ok ? await res.json().catch(() => ({})) as BrowserReply : {}
      const seconds = from ? Math.max(1, Math.round((Date.now() - from) / 1000)) : 0
      const reported = reportedCost(json)
      const usd = reported !== undefined ? reported : seconds ? Number(((Math.max(60, seconds) / 3600) * PASS_THROUGH_USD_PER_HR).toFixed(6)) : 0
      return { seconds, usd }
    },
  }
}

function reportedCost(reply: BrowserReply): number | undefined {
  if (reply.browserCost === undefined && reply.proxyCost === undefined) return undefined
  const total = Number(reply.browserCost ?? 0) + Number(reply.proxyCost ?? 0)
  return Number.isFinite(total) && total >= 0 ? Number(total.toFixed(6)) : undefined
}
