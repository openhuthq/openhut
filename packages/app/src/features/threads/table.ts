import { Children, isValidElement, type ReactNode } from 'react'
import { parseMarkdown, type BlockNode, type MarkdownExtension, type TableNode } from '@tanstack/markdown'
import { renderBlockReact } from '@tanstack/markdown/react'
import type { ChatMessage } from '@openhut/common/threads/thread.ts'
import type { Shows } from './files.ts'

export const TABLE_PREFIX = 'table:'
export type OpenTable = { botId: string; threadId: string; id: string; shows: Shows; table: ReactNode }

// Keep existing links, but hash the text before chat link chips or file previews
// change it. The same text is available even when the row is off screen.
export function tableId(table: ReactNode): string {
  let hash = 0
  const visit = (node: ReactNode) => {
    if (isValidElement<{ children?: ReactNode }>(node)) Children.forEach(node.props.children, visit)
    else if (typeof node === 'string') for (const char of node) hash = Math.imul(hash, 31) + char.charCodeAt(0) | 0
  }
  Children.forEach(table, visit)
  return (hash >>> 0).toString(36)
}

function* tables(blocks: BlockNode[]): Generator<TableNode> {
  for (const block of blocks) {
    switch (block.type) {
      case 'table': yield block; break
      case 'list': case 'footnotes':
        for (const item of block.items) yield* tables(item.children)
        break
      case 'blockquote': case 'callout': case 'component': yield* tables(block.children)
    }
  }
}

export function savedTable(messages: ChatMessage[], id: string, extensions: MarkdownExtension[]) {
  for (let at = messages.length - 1; at >= 0; at--) {
    for (const part of messages[at]!.parts) {
      if (part.type !== 'text' || typeof part.text !== 'string' || !part.text.includes('|')) continue
      const doc = parseMarkdown(part.text, { frontmatter: false, headingIds: false, extensions })
      for (const table of tables(doc.children)) {
        if (tableId(renderBlockReact(table)) === id) return table
      }
    }
  }
}
