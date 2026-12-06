import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cloudInit } from '../../src/lib/cloud-init.ts'

test('a cloud request says it sends JSON only when it has a body', () => {
  const wake = cloudInit({ method: 'POST' })
  assert.equal(new Headers(wake.headers).has('content-type'), false)
  assert.equal(wake.credentials, 'include')
  const create = cloudInit({ method: 'POST', body: '{"name":"Acme"}' })
  assert.equal(new Headers(create.headers).get('content-type'), 'application/json')
  assert.equal(new Headers(cloudInit().headers).has('content-type'), false)
})
