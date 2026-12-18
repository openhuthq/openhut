import { test } from 'node:test'
import assert from 'node:assert/strict'
import { launch } from '../../../src/features/templates/launch.ts'

test('a new agent is shown as soon as it is created, before its start finishes, and the kickoff goes out at once', async () => {
  const steps: string[] = []
  let started: (value: unknown) => void = () => undefined
  const made = await launch({
    create: async () => { steps.push('create'); return { id: 'ag_1' } },
    show: (agent) => steps.push(`show ${agent.id}`),
    start: () => { steps.push('start'); return new Promise((resolve) => { started = resolve }) },
    kickoff: (agent) => steps.push(`kickoff ${agent.id}`),
    failed: () => steps.push('failed'),
  })
  assert.equal(made.id, 'ag_1')
  assert.deepEqual(steps, ['create', 'show ag_1', 'start', 'kickoff ag_1'])
  started(undefined)
})

test('a start that fails is reported, without taking back the agent on screen', async () => {
  const errors: unknown[] = []
  const failedAgents: string[] = []
  await launch({ create: async () => ({ id: 'ag_2' }), show: () => undefined, start: async () => { throw new Error('No room for another agent.') }, failed: (error, made) => { errors.push(error); failedAgents.push(made.id) } })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(failedAgents, ['ag_2'])
  assert.equal((errors[0] as Error).message, 'No room for another agent.')
})

test('a create that fails shows nothing and starts nothing', async () => {
  const steps: string[] = []
  await assert.rejects(launch({ create: async () => { throw new Error('Name taken.') }, show: () => steps.push('show'), start: async () => steps.push('start'), failed: () => steps.push('failed') }), /Name taken/)
  assert.deepEqual(steps, [])
})
