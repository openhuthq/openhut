import { test } from 'node:test'
import assert from 'node:assert/strict'
import { freeName, fromTeam, matching, TEMPLATES } from '../../../src/features/templates/catalog.ts'

test('every template has its own id and face, a one-line outcome, instructions and two examples; three are featured', () => {
  assert.equal(new Set(TEMPLATES.map((each) => each.face)).size, TEMPLATES.length)
  assert.equal(new Set(TEMPLATES.map((each) => each.id)).size, TEMPLATES.length)
  for (const template of TEMPLATES) {
    assert.ok(template.summary.length > 10 && template.summary.length <= 120, template.id)
    assert.ok(template.instructions.length > 20, template.id)
    assert.equal(template.examples.length, 2, template.id)
  }
  assert.deepEqual(TEMPLATES.filter((each) => each.featured).map((each) => each.id), ['egghead', 'ci-fixer', 'ai-qa'])
})

test('search matches every word, in any order and case, and team templates too', () => {
  assert.deepEqual(matching({ templates: TEMPLATES, query: 'Database FAST' }).map((each) => each.id), ['db-keeper'])
  assert.equal(matching({ templates: TEMPLATES, query: '  ' }).length, TEMPLATES.length)
  assert.deepEqual(matching({ templates: TEMPLATES, query: 'zzz' }), [])
  const team = fromTeam({ id: 'tpl_abc', object: 'template', name: 'Billing Bot', face: null, summary: 'Chases unpaid invoices.', instructions: '# Billing', apps: ['linear'], sharedBy: 'maya@example.com', canRemove: false, createdAt: '2026-11-30T10:00:00.000Z' })
  assert.deepEqual(matching({ templates: [...TEMPLATES, team], query: 'invoices' }).map((each) => each.id), ['tpl_abc'])
  assert.equal(team.face, '')
})

test('a template whose name is taken gets the next free number', () => {
  assert.equal(freeName({ name: 'CI Fixer', taken: ['Ops'] }), 'CI Fixer')
  assert.equal(freeName({ name: 'AI QA', taken: ['ai qa'] }), 'AI QA 2')
  assert.equal(freeName({ name: 'CI Fixer', taken: ['ci fixer', 'CI Fixer 2'] }), 'CI Fixer 3')
})
