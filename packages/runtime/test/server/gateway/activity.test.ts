import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activity } from '../../../src/server/gateway/activity.ts'

test('an agent with a gateway call open is not quiet until the call ends', async () => {
  activity.started('ag_longcmd1')
  let done = false
  const quiet = activity.quiet({ agentId: 'ag_longcmd1', ms: 50, most: 10_000 }).then(() => { done = true })
  await new Promise((resolve) => setTimeout(resolve, 1500))
  assert.equal(done, false)
  activity.ended('ag_longcmd1')
  await quiet
  assert.equal(activity.count('ag_longcmd1'), 0)
})
