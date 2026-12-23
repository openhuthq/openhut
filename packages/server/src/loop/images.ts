import type { ImageContent, Message } from '@earendil-works/pi-ai'

const PNG_IEND = Buffer.from('0000000049454e44ae426082', 'hex')
const JPEG_END = Buffer.from([0xff, 0xd9])
const GIF_END = Buffer.from([0x00, 0x3b])
const OMITTED = '[Incomplete image omitted. Read the whole file before trying again.]'

export function withCompleteImages(message: Message): Message {
  if (message.role !== 'user' && message.role !== 'toolResult') return message
  if (typeof message.content === 'string' || !message.content.some((part) => part.type === 'image')) return message
  const content = message.content.map((part) => {
    if (part.type !== 'image' || complete(part)) return part
    return { type: 'text' as const, text: OMITTED }
  })
  return { ...message, content }
}

function complete({ data, mimeType }: ImageContent): boolean {
  if (mimeType === 'image/webp') {
    const head = Buffer.from(data.slice(0, 16), 'base64')
    return head.length === 12 && head.readUInt32LE(4) + 8 <= Buffer.byteLength(data, 'base64')
  }
  const tail = Buffer.from(data.slice(-20), 'base64')
  if (mimeType === 'image/png') return tail.subarray(-PNG_IEND.length).equals(PNG_IEND)
  if (mimeType === 'image/jpeg') return tail.subarray(-JPEG_END.length).equals(JPEG_END)
  if (mimeType === 'image/gif') return tail.subarray(-GIF_END.length).equals(GIF_END)
  return true
}
