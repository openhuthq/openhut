import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { APP_CSS, HOME, lightTokens, mockTokens, withAppTokens } from '../src/pages/tokens.ts'

test('the home page mock uses the app\'s own light tokens, so its colors follow the app', async () => {
  const [html, css] = await Promise.all([readFile(HOME, 'utf8'), readFile(APP_CSS, 'utf8')])
  assert.ok(html.includes(mockTokens(css)), 'The mock\'s app tokens differ from packages/app/src/index.css. Run npm --prefix packages/site run tokens.')
  assert.equal(lightTokens(css).ink, mockTokens(css).match(/--a-ink:([^;]+);/)?.[1])
  assert.equal(withAppTokens({ html: '<style>x</style>', css }), '<style>x</style>')
})
