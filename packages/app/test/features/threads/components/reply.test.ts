import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createServer } from 'vite'

test('one chip points at a message or an app, Reply shows only where it can point, and a card shows four buttons then More', async () => {
  const root = new URL('../../../../', import.meta.url).pathname
  const vite = await createServer({ root, configFile: false, resolve: { alias: { '@': `${root}src` } }, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'silent' })
  const client = new QueryClient()
  try {
    const { Quoted, ReplyButton, ReplyChip, Replying } = await vite.ssrLoadModule('/src/features/threads/components/reply.tsx')
    const { MessageCard } = await vite.ssrLoadModule('/src/features/threads/components/card.tsx')
    const words = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')
    const render = (component: unknown, props: object) => renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(component as never, props as never)))
    const to = { kind: 'message', id: 'msg_1', name: 'Maya', text: 'Two are late' }
    const app = { kind: 'app', id: 'art_1', name: 'Orders' }
    const chip = (each: object) => words(render(ReplyChip, { to: each, onRemove: () => undefined }))
    assert.equal(chip(to), '|Replying to Maya| · Two are late|')
    assert.equal(chip({ ...to, name: 'Scout', agentId: 'scout' }), '|Goes to Scout| · Two are late|')
    assert.equal(chip(app), '|About Orders|')
    assert.equal(words(render(Quoted, { to, botId: 'ops' })), '|Maya: Two are late|')
    assert.match(render(Quoted, { to: app, botId: 'ops' }), /href="[^"]*art_1"/)

    const reply = (message: object, can = true) => {
      const button = createElement(ReplyButton, { message: { id: 'msg_1', role: 'assistant', parts: [{ type: 'text', text: 'Done' }], ...message } } as never)
      return renderToStaticMarkup(createElement(Replying.Provider, { value: { show: () => false, ...can && { reply: () => undefined } } }, button)).includes('Reply</button>')
    }
    assert.equal(reply({}), true)
    assert.equal(reply({}, false), false)
    assert.equal(reply({ id: 'pending-ops' }), false)
    assert.equal(reply({ parts: [{ type: 'text', text: ' ' }] }), false)
    assert.equal(reply({ metadata: { notice: true } }), false)

    const labels = ['One', 'Two', 'Three', 'Four', 'Five']
    const spec = (count: number) => ({ root: 'card', elements: {
      card: { type: 'Card', props: { title: 'Pick' }, children: ['actions'] },
      actions: { type: 'Actions', props: {}, children: labels.slice(0, count) },
      ...Object.fromEntries(labels.map((label) => [label, { type: 'Button', props: { id: label, label } }])),
    } })
    const buttons = (count: number) => [...render(MessageCard, { spec: spec(count) }).matchAll(/<button[^>]*>([^<]*)/g)].map(([, label]) => label)
    assert.deepEqual(buttons(4), ['One', 'Two', 'Three', 'Four'])
    assert.deepEqual(buttons(5), ['One', 'Two', 'Three', 'Four', 'More'])
  } finally {
    client.clear()
    await vite.close()
  }
})
