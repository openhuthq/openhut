import { test } from 'node:test'
import assert from 'node:assert/strict'
import { syncBuiltinESMExports } from 'node:module'
import { setImmediate } from 'node:timers/promises'
import { activity } from '../../../src/server/gateway/activity.ts'

test('a bot with a gateway call open is not quiet until the call ends', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  syncBuiltinESMExports()
  t.after(() => {
    t.mock.timers.reset()
    syncBuiltinESMExports()
  })
  activity.started('ag_longcmd1')
  let done = false
  const quiet = activity.quiet({ botId: 'ag_longcmd1', ms: 50, most: 10_000 }).then(() => { done = true })
  t.mock.timers.tick(1500)
  await setImmediate()
  assert.equal(done, false)
  activity.ended('ag_longcmd1')
  t.mock.timers.tick(1000)
  await setImmediate()
  assert.equal(done, true)
  await quiet
  assert.equal(activity.count('ag_longcmd1'), 0)
})
