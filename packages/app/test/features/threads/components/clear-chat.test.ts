import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createServer } from 'vite'

test('mounting Clear chat under a still pointer waits for movement, while keyboard focus and confirmation work immediately', async () => {
  const root = new URL('../../../../', import.meta.url).pathname
  const vite = await createServer({ root, configFile: false, resolve: { alias: { '@': root + 'src' } }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent' })
  try {
    const { ClearChat } = await vite.ssrLoadModule('/src/features/threads/components/composer.tsx')
    const seen: boolean[] = []
    function Probe() {
      const [step, advance] = useState(0)
      const [tooltip, dialog] = ClearChat({ bot: { id: 'a' }, threadId: 'a', attachments: { items: [] }, disabled: false }).props.children
      const button = tooltip.props.children.props
      const root = tooltip.type(tooltip.props)
      const opens = (reason: string) => {
        let cancelled = false
        root.props.onOpenChange(true, { reason, cancel: () => { cancelled = true } })
        return !cancelled
      }
      assert.ok(opens('trigger-focus'))
      seen.push(opens('trigger-hover'))
      if (step === 0) button.onMouseMove({ movementX: 0, movementY: 0 })
      if (step === 1) button.onMouseMove({ movementX: 1, movementY: 0 })
      if (step === 2) button.onMouseLeave()
      if (step === 3) button.onClick()
      if (step < 4) advance(step + 1)
      assert.equal(dialog.props.open, step === 4)
      return null
    }
    renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Probe)))
    assert.deepEqual(seen, [false, false, true, false, false])
  } finally {
    await vite.close()
  }
})
