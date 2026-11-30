import { test } from 'node:test'
import assert from 'node:assert/strict'
import { freeName, matching, TEMPLATES } from '../../../src/features/templates/catalog.ts'

test('every template has its own face, a one-line job, three things it does and a sample post', () => {
  assert.equal(new Set(TEMPLATES.map((each) => each.face)).size, TEMPLATES.length)
  assert.equal(new Set(TEMPLATES.map((each) => each.id)).size, TEMPLATES.length)
  for (const template of TEMPLATES) {
    assert.ok(template.summary.length > 10 && template.summary.length <= 120, template.id)
    assert.equal(template.does.filter(Boolean).length, 3, template.id)
    assert.ok(template.sample, template.id)
  }
  assert.equal(TEMPLATES.filter((each) => each.featured).length, 3)
})

test('search matches every word, in any field, within a category', () => {
  assert.deepEqual(matching({ templates: TEMPLATES, query: 'postgres slow', category: 'All' }).map((each) => each.id), ['db-keeper'])
  assert.deepEqual(matching({ templates: TEMPLATES, query: '', category: 'Quality' }).map((each) => each.id), ['ai-qa', 'pr-reviewer'])
  assert.deepEqual(matching({ templates: TEMPLATES, query: 'zzz', category: 'All' }), [])
})

test('a template whose name is taken gets the next free number', () => {
  assert.equal(freeName({ name: 'CI Fixer', taken: ['Ops'] }), 'CI Fixer')
  assert.equal(freeName({ name: 'CI Fixer', taken: ['ci fixer', 'CI Fixer 2'] }), 'CI Fixer 3')
})
