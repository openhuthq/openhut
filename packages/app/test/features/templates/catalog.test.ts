import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inCategory, startersFor, TEMPLATES } from '../../../src/features/templates/catalog.ts'

test('the gallery leads with templates that work with nothing connected, and features only those', () => {
  for (const category of ['All', 'Engineering', 'GTM'] as const) {
    const needs = inCategory({ templates: TEMPLATES, category }).map((template) => template.connections.length > 0)
    assert.deepEqual(needs, needs.filter((each) => !each).concat(needs.filter(Boolean)))
  }
  assert.deepEqual(TEMPLATES.filter((template) => template.featured && template.connections.length), [])
})

test('a bot made from a template starts with that template’s questions, any other bot with none', () => {
  const [template] = TEMPLATES
  assert.deepEqual(startersFor(template.summary), template.examples.map(({ ask }) => ask))
  assert.deepEqual([startersFor(''), startersFor('Fixes the printer.')], [[], ['Start now', 'What do you need from me first?']])
})
