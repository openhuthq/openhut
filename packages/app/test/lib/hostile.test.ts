import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

const HOSTILE = [
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '<a href="javascript:alert(1)">click</a>',
  '[click](javascript:alert(1))',
  '<iframe src="https://evil.example"></iframe>',
  '"><svg onload=alert(1)>',
  '<style>body{display:none}</style>',
]
const DANGER = /<(script|img|iframe|svg|style)\b|<[^>]*\son\w+=|href="javascript:/i

test('a synced chat message renders hostile strings as text, never as markup', () => {
  for (const text of HOSTILE) {
    const html = renderToStaticMarkup(createElement(Markdown, { remarkPlugins: [remarkGfm] }, `Hi ${text}`))
    assert.doesNotMatch(html, DANGER, text)
  }
})
