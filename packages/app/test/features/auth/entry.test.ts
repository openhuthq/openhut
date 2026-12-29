import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('short phone entry screens scroll the title and fields together, keeping Back outside', async () => {
  const root = new URL('../../../', import.meta.url).pathname
  const vite = await createServer({
    root, configFile: false, resolve: { alias: { '@': root + 'src' } },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'silent',
    plugins: [{ name: 'phone', load(id) {
      if (id.endsWith('/lib/native.ts')) return 'export const isPhone = () => false; export function shown() {}'
      if (id.endsWith('/lib/media.ts')) return 'export const PHONE = "phone"; export function useMedia(query) { return query === PHONE }'
    } }],
  })
  try {
    const { EntryScreen } = await vite.ssrLoadModule('/src/features/auth/entry.tsx')
    for (const side of [undefined, () => createElement('i')]) {
      const props = { side, title: 'Sign in', back: { label: 'Back', onClick() {} } }
      const html = renderToStaticMarkup(createElement(EntryScreen, props, createElement('input')))
      assert.match(html, /phone:@container-size.*data-phone-nav.*overflow-y-auto.*<h1.*<input/s)
    }
  } finally {
    await vite.close()
  }
})
