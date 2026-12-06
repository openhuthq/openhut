import type { FastifyInstance, FastifyRequest } from 'fastify'
import { config } from './config.ts'
import { HttpError } from './http-error.ts'
import { sameSecret, sha } from './secrets.ts'

const HEALTH = new Set(['/health', '/api/health'])
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

export function fromProxy(req: FastifyRequest, expected = config.cloudProxySha256): boolean {
  if (!expected) return true
  const address = req.socket.remoteAddress
  const path = req.url.split('?')[0]!
  if (!address || path === '/api/computers/link' || (HEALTH.has(path) && LOOPBACK.has(address))) return true
  const given = req.headers['x-openhut-proxy']
  return typeof given === 'string' && sameSecret({ given: sha(given), expected: expected.toLowerCase() })
}

export function guardProxy(app: FastifyInstance, expected = config.cloudProxySha256): void {
  if (!expected) return
  app.addHook('onRequest', async (req) => {
    if (!fromProxy(req, expected)) throw new HttpError(403, 'Open OpenHut at its own address.')
  })
}
