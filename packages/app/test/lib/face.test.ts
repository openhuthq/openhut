import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TEMPLATES } from '../../src/features/templates/catalog.ts'
import { parseLook, templateLook } from '../../src/lib/face.ts'

test('the template catalog and saved template bots use the same creatures', () => {
  for (const { id, face } of TEMPLATES) {
    const expected = templateLook(id)
    assert.deepEqual(parseLook(JSON.parse(face)), expected)
    assert.deepEqual(parseLook({ seed: 'template_' + id, body: 0 }), expected)
  }
})
