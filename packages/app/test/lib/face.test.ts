import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TEMPLATES } from '../../src/features/templates/catalog.ts'
import { livePose, lookFor, PICKABLE_HEADS, poseOf, parseLook, randomLook, templateLook } from '../../src/lib/face.ts'
import { HEADS } from '@openhut/common/brand/avatars.js'

test('legacy agents keep a stable face and palette without adopting Hut', () => {
  const face = { seed: 'a-custom-agent', body: 2, hat: 'crown' }
  const look = parseLook(face)
  assert.equal(look?.color, '#ff635e')
  assert.equal(look?.head, randomLook(face).head)
  assert.notEqual(look?.head, 'hut')
  assert.deepEqual(parseLook(look), look)
  for (const seed of ['egghead', 'chief', 'ag_eggchief']) {
    assert.deepEqual(parseLook({ seed, body: 1 }), lookFor(seed, 'hut'))
  }
})

test('the template catalog and saved template agents use the same creatures', () => {
  for (const { id, face } of TEMPLATES) {
    const expected = templateLook(id)
    assert.notEqual(expected.head, 'hut', id)
    assert.deepEqual(parseLook(JSON.parse(face)), expected)
    assert.deepEqual(parseLook({ seed: 'template_' + id, body: 0 }), expected)
  }
})

test('every picker choice survives serialization including a recolored Hut', () => {
  for (const { id } of HEADS) {
    const look = lookFor('egghead', id, '#52caff')
    assert.deepEqual(parseLook(JSON.parse(JSON.stringify(look))), look)
  }
})

test('live avatars follow the agent through a reply', () => {
  const states = ['starting', 'thinking', 'working', 'replying', 'idle'] as const
  assert.deepEqual(states.map(livePose), ['thinking', 'thinking', 'working', 'working', 'idle'])
})

test('a face shows the agent live: a turn beats sleep, idle after replying, asleep only when its computer is', () => {
  const board = (state: 'idle' | 'thinking' | 'replying', status: 'running' | 'stopped' = 'running') => ({ id: 'ag_x', activity: 'idle' as const, status, health: null, threads: [{ id: 'th_x', typing: [], agent: { state } }] })
  assert.equal(poseOf({ status: 'stopped', board: board('thinking', 'stopped') }).pose, 'thinking')
  assert.equal(poseOf({ status: 'stopped', board: board('replying', 'stopped') }).pose, 'working')
  assert.equal(poseOf({ status: 'running', board: board('idle') }).pose, 'idle')
  assert.equal(poseOf({ status: 'running', board: board('idle', 'stopped') }).pose, 'sleep')
  assert.equal(poseOf({ status: 'stopped', board: undefined }).pose, 'sleep')
  assert.equal(poseOf({ status: 'running', board: undefined, waiting: true }).pose, 'waiting')
})

test('the face picker offers every head but Hut’s house, six to a row', () => {
  assert.deepEqual(PICKABLE_HEADS.map(({ id }) => id), HEADS.filter(({ id }) => id !== 'hut').map(({ id }) => id))
  assert.equal(PICKABLE_HEADS.length % 6, 0)
  assert.equal(parseLook(lookFor('ag_x', 'hut'))?.head, 'hut')
})
