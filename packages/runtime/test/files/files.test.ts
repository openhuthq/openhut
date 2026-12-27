import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'

const data = realpathSync(mkdtempSync(`${tmpdir()}/bot-files-`))
process.env.AGENTD_DATA = data
const { computerFiles, hostFiles } = await import('../../src/files/files.ts')
type Run = Parameters<typeof computerFiles>[0]

// Runs the real scripts, with the computer's /opt/data standing in a folder here.
const runIn = (root: string): Run => async ({ spec, command, input }) => {
  const ran = spawnSync(spec.entrypoint, command.map((word) => word.replace('/opt/data', root)), { input, encoding: 'utf8', maxBuffer: 8 << 20 })
  return { code: ran.status ?? -1, stdout: ran.stdout.replaceAll(root, '/opt/data') }
}
const homeOf = (id: string) => `${data}/agents/${id}`
const places = {
  'on this disk': { id: 'ag_hostdisk', root: homeOf('ag_hostdisk'), files: hostFiles(runIn(homeOf('ag_hostdisk'))) },
  'in its computer': { id: 'ag_insidebx', root: `${data}/computers`, files: computerFiles(runIn(`${data}/computers`)) },
}
mkdirSync(homeOf('ag_insidebx') + '/home', { recursive: true })
const skip = process.platform !== 'linux' && 'the scripts use GNU stat and base64, as the bot image does'

for (const [place, { id, root, files }] of Object.entries(places)) {
  test(`a bot's files work the same ${place}`, { skip }, async () => {
    for (const dir of ['home/uploads', 'skills/mail']) mkdirSync(`${root}/${dir}`, { recursive: true })
    writeFileSync(`${root}/skills/mail/SKILL.md`, 'Send mail')
    writeFileSync(`${data}/secret`, 'TOP SECRET')
    symlinkSync(`${data}/secret`, `${root}/home/link.txt`)
    const body = Buffer.from([0, 255, 10, 13])

    assert.equal(await files.write({ id, path: 'home/uploads/a b.bin', body, create: false }), 'home/uploads/a b.bin')
    assert.deepEqual(await files.read({ id, path: 'home/uploads/a b.bin' }), body)
    assert.equal(await files.read({ id, path: 'home/missing.txt' }), null)
    assert.equal(await files.read({ id, path: 'home/link.txt' }), null)
    assert.deepEqual(await files.stat({ id, paths: ['home/uploads/a b.bin', 'home/missing.txt', 'home/link.txt'] }), [{ path: 'home/uploads/a b.bin', size: 4 }])
    assert.deepEqual((await files.skills(id)).skills, [{ path: 'mail', head: 'Send mail' }])
    await assert.rejects(files.write({ id, path: 'skills/mail/SKILL.md', body: Buffer.alloc(0), create: false }), /missing or oversized/)
    assert.deepEqual(await files.delete({ id, paths: ['home/uploads/a b.bin', 'skills/mail'] }), ['home/uploads/a b.bin', 'skills/mail'])
    assert.equal(await files.read({ id, path: 'home/uploads/a b.bin' }), null)
    assert.deepEqual((await files.skills(id)).skills, [])
  })
}

test('a file saved before the bot moved into its computer is still found on this disk', { skip }, async () => {
  const { id, files } = places['in its computer']
  writeFileSync(`${homeOf(id)}/home/old.txt`, 'old')
  assert.equal((await files.read({ id, path: 'home/old.txt' }))?.toString(), 'old')
  assert.deepEqual(await files.stat({ id, paths: ['home/old.txt'] }), [{ path: 'home/old.txt', size: 3 }])
})

test('a video larger than the command output limit keeps its header and tail', { skip }, async () => {
  const { id, root, files } = places['in its computer']
  const body = Buffer.alloc((9 << 20) + 1, 7)
  body.write('ftyp', 4)
  body.write('last', body.length - 4)
  writeFileSync(`${root}/home/film.mp4`, body)
  assert.deepEqual(await files.read({ id, path: 'home/film.mp4' }), body)
})

test('a partial read or changed file cannot become a chat attachment', async () => {
  const read = (stdout: string) => computerFiles(async () => ({ code: 0, stdout })).read({ id: 'ag_insidebx', path: 'home/film.mp4' })
  await assert.rejects(read('12345 8 now\nYWJj'), /incomplete/)
  await assert.rejects(read('YWJj'), /incomplete/)
  let part = 0
  const files = computerFiles(async () => ({ code: 0, stdout: `4194305 ${++part} now\n${Buffer.alloc(part === 1 ? 4194304 : 1).toString('base64')}` }))
  await assert.rejects(files.read({ id: 'ag_insidebx', path: 'home/film.mp4' }), /changed/)
})
