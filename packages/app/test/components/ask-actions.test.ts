import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createServer } from 'vite'

test('a card with the bot\'s own choices has no Decline beside them, except in the Inbox where nothing else puts it away', async () => {
  const root = new URL('../../', import.meta.url).pathname
  Object.assign(globalThis, { matchMedia: () => ({ matches: false }) })
  const vite = await createServer({ root, configFile: false, resolve: { alias: { '@': `${root}src` } }, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'silent' })
  const client = new QueryClient()
  try {
    const { AskActions } = await vite.ssrLoadModule('/src/components/ask-actions.tsx')
    const { HoldAnswer } = await vite.ssrLoadModule('/src/db/asks.ts')
    const declines = (kind: string, inbox = false) => {
      const card = createElement(AskActions, { bot: { id: 'ops', name: 'Ops' }, ask: { id: 'ask_1', kind, status: 'open' }, words: false } as never)
      const held = inbox ? createElement(HoldAnswer.Provider, { value: () => undefined }, card) : card
      return renderToStaticMarkup(createElement(QueryClientProvider, { client }, held)).includes('Decline')
    }
    assert.equal(declines('send_card'), false)
    assert.equal(declines('send_card', true), true)
    assert.equal(declines('add_channel'), true)
  } finally {
    client.clear()
    await vite.close()
  }
})
