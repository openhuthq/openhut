import type { Admin, Update } from '@openhut/common/admin/admin.ts'

export type Behind = { id: string; name: string }
export type Outcome = { id: string; name: string; ok: boolean; reason: string | null }
type Steps = {
  start: (server: Behind) => Promise<Update>
  read: (server: Behind) => Promise<Admin | undefined>
  say: (text: string) => void
  wait: () => Promise<void>
  limit: number
}

export async function updateServers({ servers, steps }: { servers: Behind[]; steps: Steps }): Promise<Outcome[]> {
  const outcomes: Outcome[] = []
  for (const server of servers) {
    steps.say(`Updating ${server.name}…`)
    outcomes.push(await updateOne({ server, steps }))
  }
  return outcomes
}

async function updateOne({ server, steps }: { server: Behind; steps: Steps }): Promise<Outcome> {
  const started = await steps.start(server).catch((error: unknown) => error instanceof Error ? error : new Error(String(error)))
  if (started instanceof Error) return { ...server, ok: false, reason: started.message }
  for (let tries = 0; tries < steps.limit; tries++) {
    await steps.wait()
    const admin = await steps.read(server).catch(() => undefined)
    if (!admin) continue
    if (admin.server.update?.status === 'failed') return { ...server, ok: false, reason: admin.server.update.reason ?? 'The update stopped before it finished.' }
    if (!admin.server.update && admin.server.build === started.to) return { ...server, ok: true, reason: null }
  }
  return { ...server, ok: false, reason: 'It didn\'t finish in time. Settings › Updates shows when it does.' }
}

export function updateProblem(reason?: string | null): string {
  const text = reason?.toLowerCase() ?? ''
  if (text.includes('previous one is running')) return 'The previous version is running again. Check it before retrying.'
  if (text.includes('already running')) return 'An update is already running. Check back when it finishes.'
  if (text.includes('newer version')) return 'A newer version is available. Check for updates again.'
  if (text.includes('download')) return 'Couldn’t download the new version. Check the connection and try again.'
  if (text.includes('finish in time') || text.includes('finish within')) return 'The update took longer than expected. Check your version before trying again.'
  return 'Couldn’t confirm the update. Check your version before trying again.'
}
