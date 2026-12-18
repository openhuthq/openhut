import { createServer } from 'node:net'
import '../../../src/server/agents/agent-service.ts'
import { apply } from '../../../src/server/agents/apply.ts'
import { db } from '../../../src/server/platform/db.ts'
import { HERE } from '../../../src/server/team/home.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'

export function signIn(_: { email?: string } = {}) {
  return { device: { me: HERE } }
}

export async function refresh(): Promise<void> {
  for (const { id } of await db.selectFrom('agent').select('id').execute()) await apply.request(id).catch(() => undefined)
}

export async function putMessage({ id, thread, message }: { id: string; thread: string; message: Record<string, unknown> }): Promise<void> {
  const body = JSON.stringify({ ...message, id })
  await db.insertInto('message').values({ id, thread_id: thread, body }).onConflict((oc) => oc.column('id').doUpdateSet({ body })).execute()
  threadService.reread()
}

export function fakeAgentd({ path = process.env.AGENTD_SOCK }: { path?: string } = {}) {
  const files = new Map<string, string>()
  const applied = new Map<string, boolean>()
  const applies: { id: string; at: number; change: string }[] = []
  const keys = new Map<string, string>()
  const failing = new Set<string>()
  const features = { browser: false }
  const image = { ready: true }
  const server = createServer({ allowHalfOpen: true }, (sock) => {
    let raw = ''
    sock.setEncoding('utf8').on('data', (chunk) => {
      raw += chunk
      const lines = raw.split('\n')
      if (lines.length < 2) return
      const req = JSON.parse(lines[0] ?? '{}')
      if (req.cmd === 'write' && lines.length < 3) return
      const key = `${req.id}/${req.path}`
      if (req.cmd === 'write') files.set(key, Buffer.from(lines[1] ?? '', 'base64').toString('utf8'))
      const restartKey = req.files?.['restart.key']
      const moved = keys.has(req.id) && keys.get(req.id) !== restartKey
      const change = !moved ? 'none' : req.restart === false ? 'pending' : 'restarted'
      if (req.cmd === 'apply' && !failing.has(req.id)) applied.set(req.id, req.running)
      if (req.cmd === 'apply' && change !== 'pending') keys.set(req.id, restartKey)
      if (req.cmd === 'apply') applies.push({ id: req.id, at: Date.now(), change })
      if (req.cmd === 'rm') applied.delete(req.id)
      if (req.cmd === 'stop' && applied.has(req.id)) applied.set(req.id, false)
      const resumed = applied.has(req.id)
      if (req.cmd === 'resume' && resumed) applied.set(req.id, true)
      const states = Object.fromEntries([...applied].map(([id, running]) => [id, running ? 'running' : 'exited']))
      const replies: Record<string, unknown> = {
        ps: { states }, health: { firewall: true, imageReady: image.ready, features }, apply: { applied: req.id, change }, rm: { removed: req.id }, stop: { stopped: req.id }, write: { path: req.path },
        read: { body: files.has(key) ? Buffer.from(files.get(key) ?? '').toString('base64') : null }, skills: { skills: [], bundled: '' }, delete: { removed: req.paths ?? [] },
        resume: { resumed }, pause: { paused: resumed }, top: { processes: [] },
      }
      if (req.cmd === 'apply' && failing.has(req.id)) return sock.end(JSON.stringify({ ok: false, error: 'Pool overlaps with other one on this address space' }))
      sock.end(JSON.stringify({ ok: true, ...(replies[req.cmd] as object) }))
    })
  }).listen(path)
  server.unref()
  return { files, applied, applies, failing, features, image }
}
