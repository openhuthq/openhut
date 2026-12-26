import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import type { WebSocket } from 'ws'
import { PROTOCOL, SETUP } from '@openhut/runtime/contract.ts'
import { link } from '../../src/computers/link.ts'

test('a reconnect stays updating until the new socket sends a valid hello', t => {
  const id = 'cmp_starting'
  const connect = () => {
    const socket = Object.assign(new EventEmitter(), { send() {}, close() { socket.emit('close') } })
    t.after(() => socket.close())
    link.hold({ computerId: id, socket: socket as unknown as WebSocket, onHello() {}, onGone() {} })
    return socket
  }
  const hello = { protocol: PROTOCOL, setup: SETUP, build: 'dev', freeGb: 20, gvisor: true }
  const first = connect()
  first.emit('message', JSON.stringify({ ...hello, leaving: true }))
  const next = connect()
  next.emit('message', '{}')
  assert.equal(link.updating(id), true)
  assert.equal(link.up(id), false)
  next.emit('message', JSON.stringify(hello))
  assert.equal(link.up(id), true)
  assert.equal(link.updating(id), false)
})
