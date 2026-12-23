import { connect, type ClientHttp2Session } from 'node:http2'
import { sign } from 'node:crypto'
import { config } from '../../platform/config.ts'
import { HttpError, messageOf } from '../../platform/http-error.ts'

export const BUNDLE_ID = 'dev.openhut.app'
const TOKEN_MS = 50 * 60_000
const TIMEOUT_MS = 15_000

export type Alert = { title: string; body: string; group: string; collapse: string; url: string; face?: string | null }

let token: { value: string; at: number } | undefined
let session: ClientHttp2Session | undefined

export const apns = {
  async send({ device, alert }: { device: string; alert: Alert }): Promise<'sent' | 'gone'> {
    const apple = config.apns
    if (!apple) throw new HttpError(503, 'Push isn\'t set up on this server.')
    const payload = JSON.stringify(payloadOf(alert))
    const { status, reason } = await post({ apple, path: `/3/device/${device}`, payload, collapse: alert.collapse })
    if (status === 200) return 'sent'
    if (status === 410 || reason === 'BadDeviceToken' || reason === 'DeviceTokenNotForTopic') return 'gone'
    throw new HttpError(502, `Apple didn't take the push (${status} ${reason ?? ''}).`)
  },
}

export function payloadOf(alert: Alert) {
  const bot = { id: alert.group, name: alert.title, ...alert.face ? { face: alert.face } : {} }
  return { aps: { alert: { title: alert.title, body: alert.body }, sound: 'default', 'thread-id': alert.group, 'mutable-content': 1 }, url: alert.url, agent: bot, thread: alert.collapse }
}

function post({ apple, path, payload, collapse }: { apple: NonNullable<typeof config.apns>; path: string; payload: string; collapse: string }): Promise<{ status: number; reason?: string }> {
  return new Promise((resolve, reject) => {
    const client = open(apple.host)
    const request = client.request({ ':method': 'POST', ':path': path, authorization: `bearer ${jwtOf(apple)}`, 'apns-topic': BUNDLE_ID, 'apns-push-type': 'alert', 'apns-collapse-id': collapse.slice(0, 64), 'content-type': 'application/json' })
    request.setTimeout(TIMEOUT_MS, () => request.close())
    let status = 0
    let body = ''
    request.on('response', (headers) => { status = Number(headers[':status']) })
    request.setEncoding('utf8')
    request.on('data', (chunk: string) => { body += chunk })
    request.on('end', () => resolve({ status, reason: reasonOf(body) }))
    request.on('error', (err) => { session = undefined; reject(new HttpError(502, `Couldn't reach Apple's push service: ${messageOf(err)}`)) })
    request.end(payload)
  })
}

function open(host: string): ClientHttp2Session {
  if (session && !session.closed && !session.destroyed) return session
  session = connect(host)
  session.on('error', () => { session = undefined })
  session.on('close', () => { session = undefined })
  session.unref()
  return session
}

function jwtOf(apple: NonNullable<typeof config.apns>): string {
  if (token && Date.now() - token.at < TOKEN_MS) return token.value
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const unsigned = `${part({ alg: 'ES256', kid: apple.keyId })}.${part({ iss: apple.team, iat: Math.floor(Date.now() / 1000) })}`
  const signature = sign('sha256', Buffer.from(unsigned), { key: apple.key, dsaEncoding: 'ieee-p1363' }).toString('base64url')
  token = { value: `${unsigned}.${signature}`, at: Date.now() }
  return token.value
}

function reasonOf(body: string): string | undefined {
  try {
    const reason = (JSON.parse(body) as { reason?: unknown }).reason
    return typeof reason === 'string' ? reason : undefined
  } catch {
    return undefined
  }
}
