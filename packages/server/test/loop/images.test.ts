import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ImageContent, ToolResultMessage, UserMessage } from '@earendil-works/pi-ai'
import { withCompleteImages } from '../../src/loop/images.ts'

const png: ImageContent = { type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' }
const note = { type: 'text', text: '[Incomplete image omitted. Read the whole file before trying again.]' }

test('replaying a tool result skips only the cut-off screenshots and leaves the saved result intact', () => {
  const partial = { ...png, data: png.data.slice(0, 64) }
  const label = { type: 'text' as const, text: 'Screenshots' }
  const saved: ToolResultMessage = {
    role: 'toolResult', toolName: 'codemode', toolCallId: 'c1', isError: false, timestamp: 1,
    content: [label, partial, png, partial],
  }
  const original = structuredClone(saved)
  for (const attempt of [1, 2]) {
    assert.deepEqual(withCompleteImages(saved), { ...original, content: [label, note, png, note] }, `request ${attempt}`)
  }
  assert.deepEqual(saved, original)
})

test('an incomplete upload leaves the message and other images in place', () => {
  const images: ImageContent[] = [
    png,
    { type: 'image', mimeType: 'image/jpeg', data: Buffer.from('ffd8ffe000104a46494600010100ffd9', 'hex').toString('base64') },
    { type: 'image', mimeType: 'image/gif', data: 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' },
    { type: 'image', mimeType: 'image/webp', data: 'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA' },
  ]
  const text = { type: 'text' as const, text: 'Compare these' }
  for (const image of images) {
    const partial = { ...image, data: image.data.slice(0, -4) }
    const message: UserMessage = { role: 'user', content: [text, partial, image], timestamp: 1 }
    assert.deepEqual(withCompleteImages(message).content, [text, note, image], image.mimeType)
  }
})
