import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('inline video keeps native controls, file access and a bounded retry', async () => {
  const root = new URL('../../../../', import.meta.url).pathname
  const vite = await createServer({
    root, configFile: false, resolve: { alias: { '@': root + 'src' } },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'silent',
    plugins: [{ name: 'screen', load(id) {
      if (id.endsWith('/lib/media.ts')) return 'export const PHONE = "phone"; export let phone = false; export function setPhone() { phone = true }; export function useMedia() { return phone }'
    } }],
  })
  try {
    const { VideoThumb } = await vite.ssrLoadModule('/src/features/threads/components/player.tsx')
    const { setPhone } = await vite.ssrLoadModule('/src/lib/media.ts')
    let opens = 0
    let failures = 0
    const props = { src: '/clip.mp4', name: 'clip.mp4', onOpen: () => opens++, onError: () => failures++ }
    const desktop = renderToStaticMarkup(createElement(VideoThumb, props))
    assert.match(desktop, /absolute top-2 right-2/)
    setPhone()
    const phone = renderToStaticMarkup(createElement(VideoThumb, props))
    for (const html of [phone, desktop]) {
      assert.match(html, /<video [^>]*controls=""[^>]*playsInline=""[^>]*preload="metadata"/i)
      assert.equal(html.match(/aria-label="Open clip.mp4"/g)?.length, 1)
    }
    assert.doesNotMatch(phone, /absolute/)
    function Probe() {
      const [step, advance] = useState(0)
      const [frame, file] = VideoThumb(props).props.children
      const video = frame.props.children[0].props
      assert.equal(video.src, step < 3 ? '/clip.mp4#t=0.001' : '/clip.mp4')
      if (!step) file.props.onClick()
      const code = [0, 1, 2, 4][step]
      video.onError({ currentTarget: { error: code ? { code, MEDIA_ERR_ABORTED: 1, MEDIA_ERR_DECODE: 3 } : null } })
      if (step < 3) advance(step + 1)
      return null
    }
    renderToStaticMarkup(createElement(Probe))
    assert.equal(opens, 1)
    assert.equal(failures, 1)
  } finally {
    await vite.close()
  }
})
