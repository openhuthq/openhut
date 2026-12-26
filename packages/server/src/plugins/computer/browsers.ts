import { config } from '../../server/platform/config.ts'
import { createBrowserUseBrowsers } from './browser-use.ts'
import { createSteelBrowsers } from './steel.ts'

export type BrowserSession = {
  id: string
  cdpUrl: string
  liveUrl: string
  profileId?: string
}

export type Browsers = {
  deleteProfile?(profileId: string): Promise<void>
  available(): boolean
  open(req: { botId: string; profileId?: string }): Promise<BrowserSession>
  liveUrl(req: { session: BrowserSession; control: boolean }): string
  close(req: { sessionId: string }): Promise<{ seconds: number; usd: number }>
}

export function createMemoryBrowsers(): Browsers {
  let seq = 0
  return {
    available: () => true,
    async open({ botId, profileId }) {
      const id = `mem_${++seq}_${botId}`
      return { id, cdpUrl: `ws://127.0.0.1:0/${id}`, liveUrl: `about:blank#${id}`, profileId: profileId ?? `prof_${botId}` }
    },
    liveUrl({ session, control }) {
      return `${session.liveUrl}?interactive=${control ? 'true' : 'false'}`
    },
    async close() {
      return { seconds: 0, usd: 0 }
    },
  }
}

const unavailable: Browsers = {
  available: () => false,
  async open() { throw new Error('Browser isn\'t set up on this server.') },
  liveUrl({ session }) { return session.liveUrl },
  async close() { return { seconds: 0, usd: 0 } },
}

let active: Browsers = defaultBrowsers()

function defaultBrowsers(): Browsers {
  if (config.fakeSandbox) return createMemoryBrowsers()
  if (config.browserUseApiKey) return createBrowserUseBrowsers({ apiKey: config.browserUseApiKey })
  if (config.steelUrl) return createSteelBrowsers({ baseUrl: config.steelUrl })
  return unavailable
}

export const browsers: Browsers = {
  async deleteProfile(profileId) {
    if (active.deleteProfile) await active.deleteProfile(profileId)
  },
  available: () => active.available(),
  open: (req) => active.open(req),
  liveUrl: (req) => active.liveUrl(req),
  close: (req) => active.close(req),
}

export function setBrowsers(next: Browsers): void {
  active = next
}
