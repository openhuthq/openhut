import type { FastifyInstance, FastifyRequest } from 'fastify'
import { config } from './config.ts'
import { HttpError } from './http-error.ts'
import { sameSecret, sha } from './secrets.ts'

const HEALTH = new Set(['/health', '/api/health'])
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

export function fromProxy(req: FastifyRequest, expected = config.cloudProxySha256, exposed = config.exposed): boolean {
  const address = req.socket.remoteAddress
  const path = req.url.split('?')[0]!
  if (!expected) return !exposed || !address || LOOPBACK.has(address) || path === '/api/computers/link'
  if (!address || path === '/api/computers/link' || (HEALTH.has(path) && LOOPBACK.has(address))) return true
  const given = req.headers['x-openhut-proxy']
  return typeof given === 'string' && sameSecret({ given: sha(given), expected: expected.toLowerCase() })
}

export function guardProxy(app: FastifyInstance, settings: () => { expected?: string; exposed?: boolean } = () => ({ expected: config.cloudProxySha256, exposed: config.exposed })): void {
  app.addHook('onRequest', async (req) => {
    const { expected, exposed = false } = settings()
    if (!fromProxy(req, expected, exposed)) throw new HttpError(403, 'Open OpenHut at its own address.')
  })
}
