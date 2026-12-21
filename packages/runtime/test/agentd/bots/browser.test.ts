import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, connect, type Socket } from 'node:net'
import { once } from 'node:events'
import { PassThrough } from 'node:stream'
import { browserControl, downLine, FREE_POLICY, HELD_POLICY, PAUSE_LEASE_MS, policyOf, relay } from '../../../src/agentd/bots/browser.ts'
import { socketExec } from '../../../src/agentd/computers/boat.ts'
import type { Exec } from '../../../src/agentd/computers/computer.ts'
import { WebSocketServer } from 'ws'

test('while a person uses the computer the bot may look but not act', () => {
  const held = JSON.parse(HELD_POLICY)
  assert.equal(held.default, 'deny')
  for (const look of ['snapshot', 'url', 'title', 'gettext', 'screenshot', 'stream_status']) assert.ok(held.allow.includes(look), look)
  for (const act of ['navigate', 'click', 'fill', 'eval', 'scroll', 'press', 'type']) assert.ok(!held.allow.includes(act), act)
  assert.deepEqual(JSON.parse(FREE_POLICY), { default: 'allow' })
})

test('the viewer gets tabs and page changes as they are, commands without their arguments, results without their data, and no frames', () => {
  assert.equal(downLine('{"type":"url","url":"https://example.com/"}'), '{"type":"url","url":"https://example.com/"}')
  assert.equal(downLine('{"type":"tabs","tabs":[]}'), '{"type":"tabs","tabs":[]}')
  assert.deepEqual(JSON.parse(downLine('{"type":"command","action":"fill","params":{"selector":"#password","value":"hunter2","url":"https://a.test/"}}') ?? ''), { type: 'command', id: '', action: 'fill', url: 'https://a.test/' })
  assert.deepEqual(JSON.parse(downLine('{"type":"result","id":"r1","action":"gettext","success":true,"data":{"text":"the whole page"}}') ?? ''), { type: 'result', id: 'r1' })
  assert.equal(downLine('{"data":"/9j/4AAQ","seq":3,"type":"frame"}'), undefined)
  assert.equal(downLine('{"type":"console","text":"hi"}'), undefined)
  assert.equal(downLine('not json'), undefined)
})

test('a pause holds the bot until it is lifted, and lifts itself if the server stops renewing it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  void browserControl.pause({ id: 'ag_pause001', on: true })
  assert.equal(policyOf('ag_pause001'), HELD_POLICY)
  void browserControl.pause({ id: 'ag_pause001', on: false })
  assert.equal(policyOf('ag_pause001'), FREE_POLICY)
  void browserControl.pause({ id: 'ag_pause001', on: true })
  t.mock.timers.tick(PAUSE_LEASE_MS - 1)
  void browserControl.pause({ id: 'ag_pause001', on: true })
  t.mock.timers.tick(PAUSE_LEASE_MS - 1)
  assert.equal(policyOf('ag_pause001'), HELD_POLICY)
  t.mock.timers.tick(1)
  assert.equal(policyOf('ag_pause001'), FREE_POLICY)
})

test('the relay passes only safe lines down and closes the bridge when the viewer leaves', async () => {
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const bridge: Exec = { stdin, stdout, exit: new Promise(() => undefined), kill: () => undefined }
  const server = createServer((sock: Socket) => relay({ sock, bridge })).listen(0)
  await once(server, 'listening')
  const viewer = connect((server.address() as { port: number }).port).setEncoding('utf8')
  await once(viewer, 'connect')
  stdout.write('{"data":"x","seq":1,"type":"frame"}\n{"type":"url","url":"https://a.test/"}\n')
  const [line] = await once(viewer, 'data')
  assert.equal(line, '{"type":"url","url":"https://a.test/"}\n')
  viewer.destroy()
  await once(stdin, 'finish')
  server.close()
})

test('a stream whose handshake fails ends once, without crashing the server', async () => {
  const server = createServer((sock) => sock.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'))
  await once(server.listen(0, '127.0.0.1'), 'listening')
  const port = (server.address() as { port: number }).port
  const bridge = socketExec(new URL(`ws://127.0.0.1:${port}/`))
  let out = ''
  bridge.stdout.on('data', (chunk: Buffer) => { out += String(chunk) })
  assert.equal(await bridge.exit, 1)
  bridge.kill()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(out, '{"type":"closed"}\n')
  server.close()
})

test('a stream keeps its pings to itself, so the browser on Boat never sees them', async () => {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' })
  await once(server, 'listening')
  const heard: string[] = []
  server.on('connection', (ws) => ws.on('message', (data) => heard.push(String(data))))
  const bridge = socketExec(new URL(`ws://127.0.0.1:${(server.address() as { port: number }).port}/`))
  await once(server, 'connection')
  bridge.stdin?.write('{"type":"ping"}\n{"type":"input"}\n')
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual(heard, ['{"type":"input"}'])
  bridge.kill()
  await bridge.exit
  server.close()
})
