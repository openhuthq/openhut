import { test } from 'node:test'
import assert from 'node:assert/strict'
import { onOwnConnection } from '../../src/lib/own-connection.ts'

const path = '/api/threads/th_1/files?name=a.png'
const big = new Blob([new Uint8Array(230 << 10)])

test('a big body asks for a pass and then goes without cookies, so it gets a connection of its own', async () => {
  const asked: unknown[] = []
  const init = await onOwnConnection({ path, init: { method: 'POST', body: big, headers: { 'content-type': 'application/octet-stream' } }, send: async (to, how) => { asked.push([to, how.body]); return Response.json({ object: 'pass', pass: 'p1' }) } })
  assert.deepEqual(asked, [['/api/passes', JSON.stringify({ path })]])
  assert.equal(init.credentials, 'omit')
  assert.equal(init.body, big)
  assert.deepEqual(Object.fromEntries(new Headers(init.headers)), { 'content-type': 'application/octet-stream', 'x-openhut-pass': 'p1' })
})

test('small bodies, text and a server without passes are sent as they are', async () => {
  const never = async (): Promise<Response> => { throw new Error('No pass needed.') }
  for (const body of [new Blob(['hi']), JSON.stringify({ text: 'x'.repeat(300 << 10) })]) {
    const init = { method: 'POST', body }
    assert.equal(await onOwnConnection({ path, init, send: never }), init)
  }
  const init = { method: 'POST', body: big }
  assert.equal(await onOwnConnection({ path, init, send: async () => new Response('{}', { status: 404 }) }), init)
})
