import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TEMPLATES } from '../../src/features/templates/catalog.ts'
import { livePose, lookFor, poseOf, parseLook, randomLook, templateLook } from '../../src/lib/face.ts'
import { HEADS } from '@openhut/common/brand/avatars.js'

test('legacy bots keep a stable face and palette', () => {
  const face = { seed: 'a-custom-agent', body: 2, hat: 'crown' }
  const look = parseLook(face)
  assert.equal(look?.color, '#ff635e')
  assert.equal(look?.head, randomLook(face).head)
  assert.deepEqual(parseLook(look), look)
})

test('the template catalog and saved template bots use the same creatures', () => {
  for (const { id, face } of TEMPLATES) {
    const expected = templateLook(id)
    assert.deepEqual(parseLook(JSON.parse(face)), expected)
    assert.deepEqual(parseLook({ seed: 'template_' + id, body: 0 }), expected)
  }
})

test('every picker choice survives serialization', () => {
  for (const { id } of HEADS) {
    const look = lookFor('egghead', id, '#52caff')
    assert.deepEqual(parseLook(JSON.parse(JSON.stringify(look))), look)
  }
})

test('live avatars follow the bot through a reply', () => {
  const states = ['starting', 'thinking', 'working', 'replying', 'idle'] as const
  assert.deepEqual(states.map(livePose), ['thinking', 'thinking', 'working', 'working', 'idle'])
})

test('a face shows the bot live: what waits for you first, then a turn, and asleep only when someone paused it', () => {
  const board = (state: 'idle' | 'thinking' | 'replying', status: 'running' | 'stopped' | 'paused' = 'running') => ({ id: 'ag_x', activity: 'idle' as const, status, health: null, threads: [{ id: 'th_x', typing: [], agent: { state } }] })
  assert.equal(poseOf({ status: 'stopped', board: board('thinking', 'stopped') }).pose, 'thinking')
  assert.equal(poseOf({ status: 'stopped', board: board('replying', 'stopped') }).pose, 'working')
  assert.equal(poseOf({ status: 'running', board: board('idle') }).pose, 'idle')
  assert.equal(poseOf({ status: 'running', board: board('idle', 'stopped') }).pose, 'idle')
  assert.equal(poseOf({ status: 'running', board: board('idle', 'paused') }).pose, 'sleep')
  assert.equal(poseOf({ status: 'paused', board: board('idle', 'paused'), waiting: true }).pose, 'waiting')
  assert.equal(poseOf({ status: 'running', board: undefined, waiting: true }).pose, 'waiting')
  assert.equal(poseOf({ status: 'running', board: { ...board('thinking'), waiting: true } }).pose, 'waiting')
  assert.equal(poseOf({ status: 'running', board: board('idle', 'stopped'), waiting: true }).pose, 'waiting')
})

test('every bot keeps the face it had, and one saved with the retired hut gets a normal one', () => {
  assert.deepEqual(['ag_1', 'ag_2', 'ag_3', 'ag_ops', 'ag_growth'].map((seed) => randomLook({ seed }).head), ['dune', 'mimo', 'pogo', 'pip', 'fig'])
  assert.deepEqual(parseLook({ seed: 'ag_1', head: 'hut', color: '#ffc436' }), randomLook({ seed: 'ag_1' }))
  assert.equal(HEADS.length % 6, 0, 'the picker shows six to a row')
})
