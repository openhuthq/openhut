import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hutPage, joinBase, sameHut, inSheet, stripBase } from '../../src/lib/base.ts'

test('at the root every path stays as it is', () => {
  assert.equal(joinBase({ path: '/api/me', base: '' }), '/api/me')
  assert.equal(stripBase({ path: '/bots/ag_1', base: '' }), '/bots/ag_1')
})

test('under an organization path, app and API paths gain the prefix once and lose it on the way back', () => {
  assert.equal(joinBase({ path: '/api/me', base: '/acme' }), '/acme/api/me')
  assert.equal(joinBase({ path: '/acme/api/me', base: '/acme' }), '/acme/api/me')
  assert.equal(joinBase({ path: '/', base: '/acme' }), '/acme/')
  assert.equal(joinBase({ path: 'https://cloud.openhut.dev/billing', base: '/acme' }), 'https://cloud.openhut.dev/billing')
  assert.equal(joinBase({ path: '//cdn.example.com/x.js', base: '/acme' }), '//cdn.example.com/x.js')
  assert.equal(joinBase({ path: 'blob:https://x/1', base: '/acme' }), 'blob:https://x/1')
  assert.equal(stripBase({ path: '/acme/bots/ag_1', base: '/acme' }), '/bots/ag_1')
  assert.equal(stripBase({ path: '/acme', base: '/acme' }), '/')
  assert.equal(stripBase({ path: '/acmeco/bots', base: '/acme' }), undefined)
})

test('the organization switcher marks the organization whose path the page is under', () => {
  const here = 'https://cloud.openhut.dev/acme/bots/ag_1'
  assert.equal(sameHut({ url: 'https://cloud.openhut.dev/acme/', here, base: '/acme' }), true)
  assert.equal(sameHut({ url: 'https://cloud.openhut.dev/side', here, base: '/acme' }), false)
  assert.equal(sameHut({ url: 'https://bots.example.com/', here: 'https://bots.example.com/bots', base: '' }), true)
  assert.equal(sameHut({ url: 'not a url', here, base: '/acme' }), false)
})

test('hutPage is true only for a page inside this hut, so shared pages still open in a new tab', () => {
  const here = 'https://cloud.openhut.dev/acme/bots/ag_1'
  assert.equal(hutPage({ url: 'https://cloud.openhut.dev/acme/bots/ag_1/a/art_1', here, base: '/acme' }), true)
  assert.equal(hutPage({ url: '/acme/bots/ag_2', here, base: '/acme' }), true)
  assert.equal(hutPage({ url: 'https://cloud.openhut.dev/acme/apps?open=team-apps&id=app_1', here, base: '/acme' }), true)
  assert.equal(hutPage({ url: 'https://cloud.openhut.dev/acme/work?open=team-apps&id=app_1', here, base: '/acme' }), true)
  assert.equal(hutPage({ url: 'https://cloud.openhut.dev/acme/inbox', here, base: '/acme' }), true)
  assert.equal(hutPage({ url: 'https://cloud.openhut.dev/acme/share/tok', here, base: '/acme' }), false)
  assert.equal(hutPage({ url: 'https://cloud.openhut.dev/other/bots/ag_1', here, base: '/acme' }), false)
  assert.equal(hutPage({ url: 'https://github.com/bots/x', here, base: '/acme' }), false)
})

test('inSheet keeps phone links in the app: other sites and new-window links open in the sheet', () => {
  const here = 'https://cloud.openhut.dev/acme/bots/ag_1'
  assert.equal(inSheet({ url: 'https://github.com/x', target: '', here }), true)
  assert.equal(inSheet({ url: 'https://cloud.openhut.dev/openhut/share/tok', target: '_blank', here }), true)
  assert.equal(inSheet({ url: 'https://cloud.openhut.dev/acme/bots/ag_2', target: '', here }), false)
})
