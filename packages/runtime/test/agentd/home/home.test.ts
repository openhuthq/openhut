import { test } from 'node:test'
import assert from 'node:assert/strict'
import { constants, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'

const skip = process.platform !== 'linux' && 'needs /proc (Linux)'
const data = realpathSync(mkdtempSync(`${tmpdir()}/home-`))
process.env.AGENTD_DATA = data
process.env.OPENHUT_FAKE_SANDBOX = '1'
const { agentHome, listSkills, skillsFound } = await import('../../../src/agentd/home/home.ts')
const { openInside, readInside } = await import('../../../src/agentd/home/safe-fs.ts')
const id = 'ag_hometest'
const root = `${data}/agents/${id}`
mkdirSync(`${root}/memories`, { recursive: true })
mkdirSync(`${root}/skills/invoices`, { recursive: true })
writeFileSync(`${root}/memories/MEMORY.md`, 'Late means 5 days.\n§\nRefunds need David.')
writeFileSync(`${root}/skills/invoices/SKILL.md`, '---\nname: invoices\n---\n')
writeFileSync(`${data}/secret`, 'TOP SECRET')

test('a path names one kind of thing in the home, and anything else is refused', () => {
  assert.equal(agentHome.kindOf('skills/research/arxiv/SKILL.md'), 'skill')
  assert.equal(agentHome.kindOf('skills/research/arxiv'), 'skill-folder')
  assert.equal(agentHome.kindOf('memories/USER.md'), 'memory')
  assert.equal(agentHome.kindOf('home/uploads/notes.txt'), 'upload')
  assert.equal(agentHome.kindOf('home/reports/q3.csv'), 'file')
  for (const bad of ['config.yaml', '.env', 'memories/other.md', 'skills/.bundled_manifest', 'home/../config.yaml', 'home/', 'platforms/whatsapp/session', 'state.db', 42]) assert.equal(agentHome.kindOf(bad), undefined, String(bad))
})

test('memory: reads a saved file, rewrites it in place, never creates a missing one', { skip }, () => {
  assert.equal(agentHome.read({ id, path: 'memories/MEMORY.md' })?.toString(), 'Late means 5 days.\n§\nRefunds need David.')
  assert.equal(agentHome.read({ id, path: 'memories/USER.md' }), null)
  agentHome.write({ id, path: 'memories/MEMORY.md', body: Buffer.from('Depot closes at 18:00') })
  assert.equal(readFileSync(`${root}/memories/MEMORY.md`, 'utf8'), 'Depot closes at 18:00')
  assert.throws(() => agentHome.write({ id, path: 'memories/USER.md', body: Buffer.from('x') }), /not saved/)
})

test('a synced upload replaces the file of that name in place and keeps the old copy in the trash', () => {
  mkdirSync(`${root}/home`, { recursive: true })
  assert.equal(agentHome.write({ id, path: 'home/uploads/report.txt', body: Buffer.from('version one') }), 'home/uploads/report.txt')
  assert.equal(agentHome.write({ id, path: 'home/uploads/report.txt', body: Buffer.from('version two') }), 'home/uploads/report.txt')
  assert.equal(readFileSync(`${root}/home/uploads/report.txt`, 'utf8'), 'version two')
  assert.deepEqual(readdirSync(`${root}/home/uploads`).sort(), ['report.txt'])
  const kept = readdirSync(`${data}/trash`).find((each) => each.endsWith(id))
  assert.equal(readFileSync(`${data}/trash/${kept}/home/uploads/report.txt`, 'utf8'), 'version one')
})

test('a skill is rewritten in place, and an empty body is refused', { skip }, () => {
  agentHome.write({ id, path: 'skills/invoices/SKILL.md', body: Buffer.from('Chase late invoices.') })
  assert.equal(agentHome.read({ id, path: 'skills/invoices/SKILL.md' })?.toString(), 'Chase late invoices.')
  assert.throws(() => agentHome.write({ id, path: 'skills/invoices/SKILL.md', body: Buffer.alloc(0) }), /missing/)
  assert.throws(() => agentHome.write({ id, path: 'skills/gone/SKILL.md', body: Buffer.from('x') }), /gone/)
})

test('a symlinked memory file is never read or written', { skip }, () => {
  symlinkSync(`${data}/secret`, `${root}/memories/USER.md`)
  assert.equal(agentHome.read({ id, path: 'memories/USER.md' }), null)
  assert.throws(() => agentHome.write({ id, path: 'memories/USER.md', body: Buffer.from('pwned') }), /not saved/)
  assert.equal(readFileSync(`${data}/secret`, 'utf8'), 'TOP SECRET')
})

const skillsBase = realpathSync(mkdtempSync(`${tmpdir()}/skills-`))
const skillDir = `${skillsBase}/skills`
const skillsSecret = `${skillsBase}/skillsSecret`
mkdirSync(`${skillDir}/research/arxiv`, { recursive: true })
mkdirSync(`${skillDir}/invoices`, { recursive: true })
mkdirSync(`${skillsSecret}/keys`, { recursive: true })
writeFileSync(`${skillDir}/research/arxiv/SKILL.md`, '---\nname: arxiv\n---\nSearch papers.\n')
writeFileSync(`${skillDir}/invoices/SKILL.md`, '---\nname: invoices\n---\nChase late invoices.\n')
writeFileSync(`${skillDir}/.bundled_manifest`, 'arxiv:abc\n')
writeFileSync(`${skillsSecret}/keys/SKILL.md`, 'TOP SECRET')

test('lists skills at any depth with their first lines and the bundled manifest', { skip }, () => {
  const { skills, bundled } = listSkills(skillDir)
  assert.deepEqual(skills.map((skill) => skill.path), ['invoices', 'research/arxiv'])
  assert.match(skills[0].head, /name: invoices/)
  assert.equal(bundled, 'arxiv:abc\n')
})

const opens = (path: string) => readInside({ root: skillDir, file: `${path}/SKILL.md`, limit: 100 }) !== undefined || openInside({ root: skillDir, file: `${path}/SKILL.md`, flags: constants.O_WRONLY }) !== undefined

test('a symlinked file, a symlinked folder and a hard link are never read or written', { skip }, () => {
  mkdirSync(`${skillDir}/linkfile`)
  symlinkSync(`${skillsSecret}/keys/SKILL.md`, `${skillDir}/linkfile/SKILL.md`)
  symlinkSync(`${skillsSecret}/keys`, `${skillDir}/linkdir`)
  mkdirSync(`${skillDir}/hard`)
  linkSync(`${skillsSecret}/keys/SKILL.md`, `${skillDir}/hard/SKILL.md`)
  for (const path of ['linkfile', 'linkdir', 'hard']) {
    assert.equal(opens(path), false)
  }
  assert.deepEqual(listSkills(skillDir).skills.map((skill) => skill.path), ['invoices', 'research/arxiv'])
  assert.equal(readFileSync(`${skillsSecret}/keys/SKILL.md`, 'utf8'), 'TOP SECRET')
})

test('a skills folder swapped for a symlink shows nothing from where it points', { skip }, () => {
  renameSync(skillDir, `${skillsBase}/skills-real`)
  symlinkSync(skillsSecret, skillDir)
  assert.deepEqual(listSkills(skillDir).skills, [])
  assert.equal(opens('keys'), false)
  assert.equal(readFileSync(`${skillsSecret}/keys/SKILL.md`, 'utf8'), 'TOP SECRET')
})

test('skills found in a Boat box: a skill hides the ones nested under it, odd names are dropped', () => {
  const found = skillsFound({
    heads: [
      { file: 'grp/b/SKILL.md', head: 'b' }, { file: 'a/SKILL.md', head: 'a' }, { file: 'a/nested/SKILL.md', head: 'x' },
      { file: 'bad name/SKILL.md', head: 'y' }, { file: 'SKILL.md', head: 'z' },
    ],
    manifest: 'man',
  })
  assert.deepEqual(found, { skills: [{ path: 'a', head: 'a' }, { path: 'grp/b', head: 'b' }], bundled: 'man' })
})

test('a new skill is created in its own folders when asked to, and never without create', () => {
  assert.throws(() => agentHome.write({ id, path: 'skills/ops/deploys/SKILL.md', body: Buffer.from('Ship it\n') }), /gone/)
  assert.equal(agentHome.write({ id, path: 'skills/ops/deploys/SKILL.md', body: Buffer.from('Ship it\n'), create: true }), 'skills/ops/deploys/SKILL.md')
  assert.equal(readFileSync(`${root}/skills/ops/deploys/SKILL.md`, 'utf8'), 'Ship it\n')
  assert.equal(agentHome.write({ id, path: 'skills/ops/deploys/SKILL.md', body: Buffer.from('Ship it twice\n'), create: true }), 'skills/ops/deploys/SKILL.md')
  assert.equal(readFileSync(`${root}/skills/ops/deploys/SKILL.md`, 'utf8'), 'Ship it twice\n')
})
