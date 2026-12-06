import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BRAND_ICONS } from '../../../src/components/brand-icons.ts'
import { SHELVES } from '../../../src/config/catalog.ts'
import { CATEGORIES, freeName, fromTeam, inCategory, TEMPLATES } from '../../../src/features/templates/catalog.ts'

const wear = (face: string) => {
  const look = JSON.parse(face)
  return `${look.body}/${look.hat}/${look.eyewear}/${look.extra}`
}

test('every template has its own id and look, a one-line outcome, instructions, two examples and a category; two are featured beside From scratch', () => {
  assert.equal(TEMPLATES.length, 31)
  assert.equal(new Set(TEMPLATES.map((each) => each.id)).size, TEMPLATES.length)
  assert.equal(new Set(TEMPLATES.map((each) => wear(each.face))).size, TEMPLATES.length)
  for (const template of TEMPLATES) {
    assert.ok(template.summary.length > 10 && template.summary.length <= 120, template.id)
    assert.ok(template.instructions.length > 20, template.id)
    assert.ok(template.about.length > 40 && template.about.split('. ').length <= 2, template.id)
    assert.equal(template.examples.length, 2, template.id)
    assert.ok(CATEGORIES.includes(template.category) && template.category !== 'All', template.id)
  }
  assert.deepEqual(TEMPLATES.filter((each) => each.featured).map((each) => each.id), ['ci-fixer', 'lead-researcher'])
})

test('a template only lists apps OpenHut can connect and has a logo for', () => {
  const connectable = new Set(SHELVES.flatMap((shelf) => shelf.items.map((item) => item.name)))
  for (const template of TEMPLATES) {
    for (const app of template.apps) assert.ok(connectable.has(app) && Object.hasOwn(BRAND_ICONS, app), `${template.id}: ${app}`)
  }
})

test('All shows everything; a category shows only its own, and team templates show under Team', () => {
  const team = fromTeam({ id: 'tpl_abc', object: 'template', name: 'Billing Bot', face: null, summary: 'Chases unpaid invoices.', instructions: '# Billing', apps: ['linear'], sharedBy: 'maya@example.com', canRemove: false, createdAt: '2026-11-30T10:00:00.000Z' })
  const all = [...TEMPLATES, team]
  assert.equal(inCategory({ templates: all, category: 'All' }).length, all.length)
  assert.deepEqual(inCategory({ templates: all, category: 'Team' }).map((each) => each.id), ['egghead', 'standup-summary', 'meeting-notes', 'recruiting-coordinator', 'tpl_abc'])
  assert.ok(inCategory({ templates: all, category: 'Engineering' }).some((each) => each.id === 'ai-qa'))
  for (const category of CATEGORIES.filter((each) => each !== 'All')) {
    assert.ok(inCategory({ templates: all, category }).every((each) => each.category === category), category)
  }
  assert.equal(team.face, '')
})

test('a template whose name is taken gets the next free number', () => {
  assert.equal(freeName({ name: 'CI Fixer', taken: ['Ops'] }), 'CI Fixer')
  assert.equal(freeName({ name: 'AI QA', taken: ['ai qa'] }), 'AI QA 2')
  assert.equal(freeName({ name: 'CI Fixer', taken: ['ci fixer', 'CI Fixer 2'] }), 'CI Fixer 3')
})
