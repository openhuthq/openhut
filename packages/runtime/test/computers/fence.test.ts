import { test } from 'node:test'
import { Readable } from 'node:stream'
import assert from 'node:assert/strict'
import { fenceLines, proveFence } from '../../src/computers/fence.ts'
import { inMemory, memory } from '../../src/computers/memory.ts'
import type { Computers } from '../../src/computers/computer.ts'

const spec = { id: 'fence', image: 'img', cpus: 1, memoryMib: 256, user: '10000:10000', env: {}, mounts: [], tmpfs: [], labels: {} }
const fenced = { ...memory, name: 'docker' as const, restoreFirewall: async () => undefined }

test('the host probe targets a listener agentd really holds open, so only the fence can make it fail', async () => {
  let target = ''
  const computers: Computers = { ...fenced, exec: async ({ command }) => {
    target = /'(http:\/\/10\.200\.0\.1:\d+\/)'/.exec(command.at(-1) ?? '')?.[1] ?? ''
    const answer = await fetch(target.replace('10.200.0.1', '127.0.0.1')).then((r) => `HTTP ${r.status}`, (e: Error) => e.message)
    return { stdin: null, stdout: Readable.from([`3 ${answer} =>${answer.slice(5)}\n`]), exit: Promise.resolve(0), kill: () => undefined }
  } }
  const report = await proveFence({ computers, spec })
  assert.ok(target)
  assert.deepEqual(report.checks[3], { name: 'host listener', target, expect: 'refused', got: 'HTTP 200', pass: false })
})

test('the in-memory test computer is skipped, not proven: only Docker bots have a network fence', async () => {
  const report = await proveFence({ computers: memory, spec })
  assert.deepEqual(report, { ok: true, computer: 'memory', skipped: 'memory bots have no network fence', checks: [] })
  assert.deepEqual(fenceLines(report), ['fence: skipped (memory bots have no network fence)'])
})

test('a computer that never answers is reported as a timeout, not waited on, and removed', async () => {
  const computers: Computers = { ...fenced, exec: () => new Promise(() => {}) }
  const report = await proveFence({ computers, spec, timeoutMs: 50 })
  assert.equal(report.ok, false)
  assert.equal(report.checks[0].got, 'timed out after 0.05 s')
  assert.match(fenceLines(report).at(-1) ?? '', /^fence: NOT OK on docker \(0\/6 checks passed\)$/)
  assert.equal(inMemory.has('fence'), false)
})

test('a computer that fails to start fails every check with its error', async () => {
  const computers: Computers = { ...fenced, create: () => Promise.reject(new Error('runsc is missing')) }
  const report = await proveFence({ computers, spec })
  assert.equal(report.ok, false)
  assert.ok(report.checks.every((c) => c.got === 'computer failed: runsc is missing'))
  assert.ok(report.checks.some((c) => c.target === 'http://10.200.0.1:8081/'))
})
