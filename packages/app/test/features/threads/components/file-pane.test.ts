import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

test('videos, images and text open in the file pane; other files download', async () => {
  const root = new URL('../../../../', import.meta.url).pathname
  const vite = await createServer({ root, configFile: false, resolve: { alias: { '@': `${root}src` } }, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'silent' })
  try {
    const { opensInPane } = await vite.ssrLoadModule('/src/features/threads/components/file-pane.tsx')
    for (const path of ['~/clip.mp4', '/opt/data/home/uploads/Demo.MOV', '~/a.webm', '~/a.m4v', '~/chart.png', '~/notes.md', '~/report.pdf']) assert.equal(opensInPane(path), true, path)
    for (const path of ['~/archive.zip', '~/clip.mkv', '~/letter.docx']) assert.equal(opensInPane(path), false, path)
  } finally {
    await vite.close()
  }
})
