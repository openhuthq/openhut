import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { basePath } from './address.ts'
import { config } from './config.ts'
import { errorBody } from './http-error.ts'
import { orgScope } from './org-scope.ts'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm',
}

export function webApp(req: FastifyRequest, reply: FastifyReply): FastifyReply {
  const root = !!config.cloud && !orgScope.maybe()
  const dir = root ? join(config.appDir, 'cloud') : config.appDir
  const path = decoded(req.url.split('?')[0] ?? '/').replace(root ? /^\/cloud(?=\/)/ : /^$/, '')
  if ((req.method !== 'GET' && req.method !== 'HEAD') || path.startsWith('/api/') || !existsSync(join(dir, 'index.html'))) {
    return reply.status(404).send(errorBody({ status: 404, message: `There's no ${req.method} ${path}.` }))
  }
  const asked = join(dir, normalize(path))
  const file = asked.startsWith(dir + sep) && existsSync(asked) && statSync(asked).isFile() ? asked : join(dir, 'index.html')
  const immutable = file.startsWith(join(dir, 'assets'))
  const base = root ? '' : basePath()
  return reply.type(TYPES[extname(file)] ?? 'application/octet-stream')
    .header('cache-control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache')
    .send(base && extname(file) === '.html' ? underBase({ html: readFileSync(file, 'utf8'), base }) : createReadStream(file))
}

export function underBase({ html, base }: { html: string; base: string }): string {
  const moved = html.replace(/(\s(?:src|href)=["'])\/(?!\/)/g, `$1${base}/`)
  return /<base\s/i.test(moved) ? moved : moved.replace(/<head([^>]*)>/i, `<head$1><base href="${base}/">`)
}

function decoded(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return '/'
  }
}
