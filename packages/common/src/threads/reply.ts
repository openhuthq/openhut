import type { Thread } from './thread.ts'

// The current bot is already named in the header. Preserve all other mentions.
export function addressedText(text: string, bot: string, metadata: unknown) {
  if (!text.startsWith('@') || !metadata || typeof metadata !== 'object' || !('mentions' in metadata) || !Array.isArray(metadata.mentions)) return text
  const name = metadata.mentions.find(m => m?.kind === 'agent' && m.id === bot)?.name
  const tag = '@' + name
  return name && text.startsWith(tag + ' ') ? text.slice(tag.length).trimStart() || text : text
}

export const STEP = 'data-step'

type Part = { type: string }

const textIn = (part: Part): string => part.type === 'text' && 'text' in part && typeof part.text === 'string' ? part.text : ''

export function replyOf<P extends Part>(parts: P[]): { notes: string[]; reply: P[] } {
  const at = parts.map((part) => part.type).lastIndexOf(STEP)
  return { notes: parts.slice(0, at + 1).map(textIn).filter((text) => text.trim()), reply: parts.slice(at + 1) }
}

export const replyText = (parts: Part[]): string => replyOf(parts).reply.map(textIn).join('')

export function cardPreview(thread: Pick<Thread, 'firstReply' | 'replies' | 'preview' | 'previewBy' | 'lead'>) {
  const { preview, previewBy } = thread.firstReply ?? thread
  return { text: thread.replies ? preview : '', by: thread.replies ? previewBy ?? thread.lead : thread.lead }
}

// The tool wraps the actual brief in instructions. Keep older builds compact too.
export const BUILD_APP = 'Build a private team app on your computer using the apps skill.'
export const isAppBuild = (text: string) => text.startsWith(BUILD_APP + '\n\n')
