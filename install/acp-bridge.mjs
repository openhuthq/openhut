import { spawn } from 'node:child_process'
import { createHash, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'

const [settings, ...command] = process.argv.slice(2)
const MAX_FRAME = 64 * 1024 * 1024
const PING_MS = 20_000
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const envOf = () => JSON.parse(readFileSync(settings, 'utf8')).env ?? {}
const digest = (text) => createHash('sha256').update(text).digest()
const { API_SERVER_HOST = '0.0.0.0', API_SERVER_PORT = '8642' } = envOf()

const signedIn = (req) => {
  const key = envOf().API_SERVER_KEY
  return !!key && timingSafeEqual(digest(req.headers.authorization ?? ''), digest(`Bearer ${key}`))
}

const server = createServer((req, res) => {
  if (req.url !== '/health') return res.writeHead(404).end()
  res.writeHead(signedIn(req) ? 200 : 401).end()
})

server.on('upgrade', (req, socket) => {
  if (req.url !== '/acp' || !signedIn(req) || !req.headers['sec-websocket-key']) {
    socket.end('HTTP/1.1 401 Unauthorized\r\nconnection: close\r\n\r\n')
    return
  }
  const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + GUID).digest('base64')
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${accept}\r\n\r\n`)
  socket.setNoDelay(true)
  const child = spawn(command[0], command.slice(1), { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ...envOf() } })
  const ping = setInterval(() => send(socket, Buffer.alloc(0), 9), PING_MS)
  const end = () => {
    clearInterval(ping)
    child.kill()
    if (!socket.destroyed) {
      send(socket, Buffer.alloc(0), 8)
      socket.end()
    }
  }
  child.stdout.on('data', (chunk) => send(socket, chunk, 2))
  child.on('exit', end)
  child.on('error', end)
  child.stdin.on('error', end)
  socket.on('close', end)
  socket.on('error', end)
  read(socket, (data) => child.stdin.write(data), end)
})

server.listen(Number(API_SERVER_PORT), API_SERVER_HOST)

function read(socket, onData, onClose) {
  let buf = Buffer.alloc(0)
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk])
    for (;;) {
      if (buf.length < 2) return
      const op = buf[0] & 0x0f
      const masked = buf[1] & 0x80
      let len = buf[1] & 0x7f
      let at = 2
      if (len === 126) {
        if (buf.length < 4) return
        len = buf.readUInt16BE(2)
        at = 4
      } else if (len === 127) {
        if (buf.length < 10) return
        len = Number(buf.readBigUInt64BE(2))
        at = 10
      }
      if (len > MAX_FRAME) return socket.destroy()
      const end = at + (masked ? 4 : 0) + len
      if (buf.length < end) return
      const data = Buffer.from(buf.subarray(end - len, end))
      if (masked) for (let i = 0; i < data.length; i++) data[i] ^= buf[at + (i & 3)]
      buf = buf.subarray(end)
      if (op === 8) return onClose()
      if (op === 9) send(socket, data, 10)
      if (op <= 2 && data.length) onData(data)
    }
  })
}

function send(socket, data, op) {
  if (socket.destroyed) return
  const len = data.length
  let head
  if (len < 126) head = Buffer.from([0x80 | op, len])
  else if (len < 65536) head = Buffer.from([0x80 | op, 126, len >> 8, len & 255])
  else {
    head = Buffer.alloc(10)
    head[0] = 0x80 | op
    head[1] = 127
    head.writeBigUInt64BE(BigInt(len), 2)
  }
  socket.write(Buffer.concat([head, data]))
}
