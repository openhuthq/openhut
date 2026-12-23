import { createHash, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'

const [settings] = process.argv.slice(2)
const envOf = () => JSON.parse(readFileSync(settings, 'utf8')).env ?? {}
const digest = (text) => createHash('sha256').update(text).digest()
const { API_SERVER_HOST = '0.0.0.0', API_SERVER_PORT = '8642' } = envOf()

const signedIn = (req) => {
  const key = envOf().API_SERVER_KEY
  return !!key && timingSafeEqual(digest(req.headers.authorization ?? ''), digest(`Bearer ${key}`))
}

createServer((req, res) => {
  if (req.url !== '/health') return res.writeHead(404).end()
  res.writeHead(signedIn(req) ? 200 : 401).end()
}).listen(Number(API_SERVER_PORT), API_SERVER_HOST)
