import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('only the thread enters when its bot also mounts, and both back layers remain', async () => {
  const root = new URL('../../../', import.meta.url).pathname
  const vite = await createServer({ root, configFile: false, resolve: { alias: { '@': root + 'src' } }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent' })
  try {
    const { PhonePage } = await vite.ssrLoadModule('/src/app/layout/phone-page.tsx')
    const thread = createElement(PhonePage, { to: '/bots/b', key: 't' }, 'thread')
    const stack = renderToStaticMarkup(createElement(PhonePage, { key: 'b' }, thread))
    assert.equal(stack.match(/data-slide/g)?.length, 2)
    assert.equal(stack.match(/animate-/g)?.length, 1)
    assert.match(renderToStaticMarkup(thread), /data-push[^>]*motion-safe:animate-thread-entry/)
  } finally {
    await vite.close()
  }
})
