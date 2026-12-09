import { request as httpRequest, type ClientRequest, type IncomingHttpHeaders, type IncomingMessage, type OutgoingHttpHeaders, type Server, type ServerResponse } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { Socket } from 'node:net'
import type { Duplex } from 'node:stream'
import { sleep } from '../../server/computers/sleep.ts'
import { agentd } from '../../server/platform/agentd.ts'
import { config } from '../../server/platform/config.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { agentSubnet } from '../../server/platform/network.ts'
import { HOME_ORG, orgScope } from '../../server/platform/org-scope.ts'
import { forward } from '../../server/relay/forward.ts'
import { SANDBOX } from './routes.ts'
import { artifactService } from './service.ts'

const PATH = /^\/live\/([\w-]{20,64})(\/|\?|$)/
const TOUCH_MS = 60_000
const GATEWAY = new Set([502, 503, 504])
const DROPPED = ['cookie', 'authorization', 'origin', 'referer']
const exposed = new Map<string, URL | null>()

type Target = { agentId: string; net: number; port: number; awake: boolean }
type Hop = { key: string; https: boolean; host: string; port?: number; hostHeader: string; cookie?: string; query?: string; connect?: () => Duplex }
type At = { org: string; token: string }

export const livePreviews = {
  attach(server: Server): Server {
    const emit = server.emit.bind(server)
    server.emit = ((event: string, ...args: unknown[]) => event === 'upgrade' && livePreviews.upgrade(args[0] as IncomingMessage, args[1] as Duplex, args[2] as Buffer) ? true : emit(event, ...args)) as Server['emit']
    server.on('upgrade', (_req: IncomingMessage, socket: Duplex) => { if (server.listenerCount('upgrade') === 1) socket.destroy() })
    return server
  },

  serve(req: IncomingMessage, res: ServerResponse): boolean {
    const at = atOf(req.url)
    if (!at) return false
    reach(at).then(({ target, hop }) => {
      const waiting = () => page({ res, status: 200, retry: true, text: `Waiting for the dev server on port ${target.port}. This page retries by itself. If the agent’s computer slept, ask the agent to start the dev server again.` })
      const up = send({ hop, method: req.method ?? 'GET', path: req.url ?? '/', headers: headersOf({ req, hop }) })
      up.on('response', (back) => {
        if (GATEWAY.has(back.statusCode ?? 502) && req.headers.accept?.includes('text/html')) {
          back.resume()
          return waiting()
        }
        res.writeHead(back.statusCode ?? 502, shown(back.headers))
        back.pipe(res)
      })
      up.on('error', () => {
        exposed.delete(hop.key)
        if (res.headersSent) return void res.destroy()
        waiting()
      })
      req.pipe(up)
    }, (err: unknown) => page({ res, status: err instanceof HttpError ? err.status : 503, text: messageOf(err) }))
    return true
  },

  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    const at = atOf(req.url)
    if (!at) return false
    socket.on('error', () => socket.destroy())
    reach(at).then(({ target, hop }) => {
      const url = req.url ?? '/'
      const path = hop.query ? `${url}${url.includes('?') ? '&' : '?'}${hop.query}` : url
      const up = send({ hop, method: 'GET', path, headers: headersOf({ req, hop }) })
      up.on('upgrade', (back, upstream: Socket, upHead: Buffer) => {
        socket.write(`HTTP/1.1 101 Switching Protocols\r\n${lines(back.rawHeaders)}\r\n\r\n`)
        if (upHead.length) socket.write(upHead)
        if (head.length) upstream.write(head)
        upstream.pipe(socket).pipe(upstream)
        const touching = setInterval(() => void orgScope.run(at.org, () => sleep.touch(target.agentId)).catch(() => undefined), TOUCH_MS)
        const end = () => {
          clearInterval(touching)
          socket.destroy()
          upstream.destroy()
        }
        upstream.on('close', end)
        upstream.on('error', end)
        socket.on('close', end)
      })
      up.on('response', (back) => {
        back.resume()
        socket.end(`HTTP/1.1 ${back.statusCode ?? 502} ${back.statusMessage ?? ''}\r\n\r\n`)
      })
      up.on('error', () => {
        exposed.delete(hop.key)
        socket.destroy()
      })
      up.end()
    }, () => socket.destroy())
    return true
  },
}

function atOf(url: string | undefined): At | undefined {
  const { org, url: rest } = orgScope.split(url ?? '/')
  const token = PATH.exec(rest)?.[1]
  if (!token || (!org && !orgScope.single)) return undefined
  return { org: org ?? HOME_ORG, token }
}

function reach(at: At): Promise<{ target: Target; hop: Hop }> {
  return orgScope.run(at.org, async () => {
    const target = await artifactService.liveTarget({ token: at.token })
    if (!target) throw new HttpError(404, 'This live preview has ended. Open the published version instead.')
    if (!target.awake) throw new HttpError(409, 'This live preview is asleep. Ask the agent to start it again.')
    void sleep.touch(target.agentId).catch(() => undefined)
    return { target, hop: await hopTo(target) }
  })
}

async function hopTo(target: Target): Promise<Hop> {
  const key = `${target.agentId}:${target.port}`
  const local = { key, https: false, hostHeader: `localhost:${target.port}` }
  const on = await forward.computerOf(target.agentId)
  if (forward.linked(on)) return { ...local, host: 'agent', connect: () => forward.open({ on, request: { to: 'agent', net: target.net, port: target.port } }) }
  if (config.cloud && !exposed.has(key)) {
    const { url } = await agentd.expose({ id: target.agentId, port: target.port })
    exposed.set(key, url ? new URL(url) : null)
  }
  const boat = exposed.get(key)
  if (!boat) return { ...local, host: config.fakeAgents ? '127.0.0.1' : `${agentSubnet(target.net)}.2`, port: target.port }
  const token = boat.searchParams.get('_token')
  return { key, https: true, host: boat.hostname, hostHeader: boat.host, ...token && { cookie: `_port_auth=${token}`, query: `_token=${token}` } }
}

function send({ hop, method, path, headers }: { hop: Hop; method: string; path: string; headers: OutgoingHttpHeaders }): ClientRequest {
  const options = { host: hop.host, port: hop.port, path, method, headers, ...hop.connect && { createConnection: hop.connect as () => Socket } }
  return hop.https ? httpsRequest(options) : httpRequest(options)
}

function headersOf({ req, hop }: { req: IncomingMessage; hop: Hop }): OutgoingHttpHeaders {
  const headers: OutgoingHttpHeaders = { ...req.headers, host: hop.hostHeader }
  for (const name of DROPPED) delete headers[name]
  if (hop.cookie) headers.cookie = hop.cookie
  return headers
}

function shown(headers: IncomingHttpHeaders): OutgoingHttpHeaders {
  const own = headers['content-security-policy']
  const out: OutgoingHttpHeaders = { ...headers, 'access-control-allow-origin': '*', 'content-security-policy': own ? `${SANDBOX}, ${own}` : SANDBOX }
  delete out['set-cookie']
  delete out['x-frame-options']
  return out
}

function lines(raw: string[]): string {
  const out: string[] = []
  for (let i = 0; i < raw.length; i += 2) out.push(`${raw[i]}: ${raw[i + 1]}`)
  return out.join('\r\n')
}

function page({ res, status, text, retry = false }: { res: ServerResponse; status: number; text: string; retry?: boolean }): void {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': SANDBOX, 'cache-control': 'no-store' })
  res.end(`<!doctype html><meta charset="utf-8">${retry ? '<meta http-equiv="refresh" content="2">' : ''}<title>Live preview</title><body style="margin:0;height:100vh;display:grid;place-items:center;font:14px system-ui,sans-serif;color:#6b6b6b"><p>${text}</p>`)
}
