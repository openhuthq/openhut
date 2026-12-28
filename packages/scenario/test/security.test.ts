import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decepticon } from '@openhut/common/security-demo/executors/decepticon.ts'
import { strix } from '@openhut/common/security-demo/executors/strix.ts'

for (const create of [decepticon, strix]) {
  test(`${create.name} keeps draft approval separate from local edits`, () => {
    const run = create()
    assert.throws(() => run.act('approve'), /Unavailable/)
    for (const choice of ['delegate', 'fix', 'reviewPush', 'pause']) run.act(choice)
    assert.throws(() => run.act('approve'), /Unavailable/)
    assert.throws(() => run.act('send'), /Unavailable/)
    assert.match(run.view().at(-1)!.reply, /No branch was pushed/)
    run.act('reviewPush')
    run.act('approve')
    assert.equal(run.view().filter(scene => scene.event.includes('approved a push')).length, 1)
  })

  test(`${create.name} requires fresh checks after a hold`, () => {
    const run = create()
    for (const choice of ['delegate', 'fix', 'reviewPush', 'approve', 'partial']) run.act(choice)
    assert.throws(() => run.act('decide'), /Unavailable/)
    for (const choice of ['block', 'hold']) run.act(choice)
    assert.match(run.view().at(-1)!.title, /on hold/)
    assert.throws(() => run.act('send'), /Unavailable/)
    assert.throws(() => run.act('rollout'), /Unavailable/)
    for (const choice of ['retry', 'decide', 'send', 'rollout']) run.act(choice)
    assert.equal(run.view().at(-1)!.title, 'Finding closed')
  })

  test(`${create.name} only closes after sending for review`, () => {
    const run = create()
    for (const choice of ['delegate', 'fix', 'reviewPush', 'approve', 'decide', 'send']) {
      assert.throws(() => run.act('rollout'), /Unavailable/)
      run.act(choice)
    }
    run.act('rollout')
    assert.match(run.view().at(-1)!.status, /Verified after rollout/)
    assert.throws(() => run.act('rollout'), /Unavailable/)
  })
}

test('executors keep different evidence and independent review histories', () => {
  const access = decepticon()
  const csv = strix()
  access.act('delegate')
  assert.equal(csv.view().length, 1)
  csv.act('delegate')
  assert.equal(access.view()[1].timeline?.at(-1)?.[1], 'Access confirmed')
  assert.deepEqual(csv.view()[1].comparison, [['Customer view', '4 visible fields'], ['CSV file', '5 exported fields']])
  for (const choice of ['fix', 'reviewPush', 'approve']) {
    access.act(choice)
    csv.act(choice)
  }
  assert.deepEqual(access.view().at(-1)!.rows[0], ['Former contractor', 'No report access', true])
  assert.deepEqual(csv.view().at(-1)!.rows[0], ['Customer file', '4 approved fields', true])
})

test('mutating an earlier view cannot create new actions', () => {
  const run = strix()
  run.view()[0].choices.rollout = 'Skip'
  assert.throws(() => run.act('rollout'), /Unavailable/)
  assert.throws(() => run.act('constructor'), /Unavailable/)
  assert.deepEqual(Object.keys(run.view()[0].choices), ['delegate'])
})
