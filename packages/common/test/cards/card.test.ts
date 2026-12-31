import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compileSpecStream } from '@json-render/core'
import { CARD_PROMPT, parseCard, SPEC_BLOCK } from '../../src/cards/card.ts'

test('the example card in the prompt is a valid card', () => {
  assert.ok(parseCard(compileSpecStream(SPEC_BLOCK.exec(CARD_PROMPT)?.[1] ?? '')))
})
