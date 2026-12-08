import { spawn } from 'node:child_process'
import { createHash, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'

const [settings, ...command] = process.argv.slice(2)
const MAX_FRAME = 64 * 1024 * 1024
const PING_MS = 20_000
const envOf = () => JSON.parse(readFileSync(settings, 'utf8')).env ?? {}
const digest = (text) => createHash('sha256').update(text).digest()
const { API_SERVER_HOST = '0.0.0.0', API_SERVER_PORT = '8642' } = envOf()
const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME, perMessageDeflate: false })

const signedIn = (req) => {
  const key = envOf().API_SERVER_KEY
  return !!key && timingSafeEqual(digest(req.headers.authorization ?? ''), digest(`Bearer ${key}`))
}

const server = createServer((req, res) => {
  if (req.url !== '/health') return res.writeHead(404).end()
  res.writeHead(signedIn(req) ? 200 : 401).end()
})

server.on('upgrade', (req, socket, head) => {
  if (req.url !== '/acp' || !signedIn(req)) {
    socket.end('HTTP/1.1 401 Unauthorized\r\nconnection: close\r\n\r\n')
    return
  }
  sockets.handleUpgrade(req, socket, head, (ws) => {
    const child = spawn(command[0], command.slice(1), { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ...envOf() } })
    const ping = setInterval(() => ws.ping(), PING_MS)
    const end = () => {
      clearInterval(ping)
      child.kill()
      ws.close()
    }
    child.stdout.on('data', (chunk) => ws.send(chunk))
    child.on('exit', end)
    child.on('error', end)
    child.stdin.on('error', end)
    ws.on('message', (data) => child.stdin.write(data))
    ws.on('close', end)
    ws.on('error', end)
  })
})

server.listen(Number(API_SERVER_PORT), API_SERVER_HOST)
