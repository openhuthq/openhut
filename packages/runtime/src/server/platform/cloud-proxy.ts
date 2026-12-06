import type { FastifyInstance, FastifyRequest } from 'fastify'
import { config } from './config.ts'
import { HttpError } from './http-error.ts'
import { sameSecret, sha } from './secrets.ts'

const OPEN = new Set(['/health', '/api/health', '/api/computers/link'])

export function fromProxy(req: FastifyRequest, expected = config.cloudProxySha256): boolean {
  if (!expected) return true
  if (!req.socket.remoteAddress || OPEN.has(req.url.split('?')[0]!)) return true
  const given = req.headers['x-openhut-proxy']
  return typeof given === 'string' && sameSecret({ given: sha(given), expected: expected.toLowerCase() })
}

export function guardProxy(app: FastifyInstance, expected = config.cloudProxySha256): void {
  if (!expected) return
  app.addHook('onRequest', async (req) => {
    if (!fromProxy(req, expected)) throw new HttpError(403, 'Open OpenHut at its own address.')
  })
}
