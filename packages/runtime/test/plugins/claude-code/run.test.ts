import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CoderRun } from '@openhut/common/threads/coder.ts'
import { startRun } from '../../../src/plugins/claude-code/run.ts'
import { agentd } from '../../../src/server/platform/agentd.ts'
import { sleep } from '../../../src/server/agents/sleep.ts'
import { partFeed } from '../../../src/server/threads/work.ts'

const where = { agentId: 'ag_runtest', threadId: 'th_runtest' }
const cards: CoderRun[] = []
partFeed.watch({ ...where, on: (part) => cards.push(part.data as CoderRun) })
sleep.awake = async () => {}
const answers: { output: string; code: number }[] = []
agentd.exec = async () => ({ timedOut: false, ...answers.shift()! })
const start = () => startRun({ ...where, coder: 'claude', command: () => 'claude', brief: 'Fix it', repo: '~/app', title: 'Fix the button' })

test('the card shows the moment the task is handed over, and says so when it never starts', async () => {
  cards.length = 0
  answers.push({ output: '', code: -1 })
  assert.match(await start(), /didn't start: its computer gave no answer/)
  assert.deepEqual(cards.map((card) => [card.title, card.status]), [['Fix the button', 'working'], ['Fix the button', 'failed']])
  assert.match(cards[1]!.text, /Didn't start/)
})

test('a run whose computer is lost ends as interrupted, so the agent never polls it', async () => {
  cards.length = 0
  answers.push({ output: '', code: 0 }, { output: 'Your computer stopped answering, so OpenHut restarted it.', code: -1 })
  const said = await start()
  assert.match(said, /: failed\.\nIt said: Your computer stopped answering/)
  assert.deepEqual(cards.map((card) => card.status), ['working', 'failed'])
})
