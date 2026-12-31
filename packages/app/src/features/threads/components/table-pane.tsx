import { type ReactNode, useEffect, useMemo, useRef } from 'react'
import { renderBlockReact } from '@tanstack/markdown/react'
import { GridTableIcon } from '@hugeicons/core-free-icons'
import { PaneHead } from '@/components/window'
import { LoadingState } from '@/components/loading-state'
import { EXTENSIONS, tree } from '@/components/markdown'
import { withoutTags } from '@openhut/common/threads/tags.ts'
import { FullTable } from '@/components/text-view'
import { useThread } from '@/db/threads'
import { savedTable, type OpenTable } from '../table'
import { ChatFiles, REPLY_PARTS, ShownFiles } from './messages'

// A table is found again by its words, so it is read here just like in its reply.
const AS_SAID = [...EXTENSIONS, tree({ name: 'tagless', change: withoutTags })]

type TableRef = { botId: string; threadId: string; id: string }

type Enlarge = { onEnlarge?: (enlarged: boolean) => void }

function Fitted({ onEnlarge, children }: Enlarge & { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const table = box.current?.querySelector('.table-scroll')
    if (table && table.scrollWidth > table.clientWidth) onEnlarge?.(true)
  }, [])
  return <div ref={box}>{children}</div>
}

function SavedTable({ botId, threadId, id, onEnlarge }: TableRef & Enlarge) {
  const thread = useThread({ botId, threadId })
  const messages = thread.data?.messages
  const table = useMemo(() => messages && savedTable(messages, id, AS_SAID), [messages, id])
  if (table) return <Fitted onEnlarge={onEnlarge}>{renderBlockReact(table, { components: { ...REPLY_PARTS, table: FullTable } })}</Fitted>
  if (thread.isPending || thread.isPlaceholderData) return <LoadingState icon={GridTableIcon} line="Opening table…" />
  if (thread.error) return <LoadingState failed icon={GridTableIcon} line="Couldn’t open the table" onRetry={() => void thread.refetch()} />
  return <LoadingState failed icon={GridTableIcon} line="This table is no longer in the chat" />
}

export function TablePane({ botId, threadId, id, opened, sheet, enlarged, onEnlarge, onClose }: TableRef & Enlarge & { opened?: OpenTable; sheet?: boolean; enlarged?: boolean; onClose: () => void }) {
  const selected = opened?.id === id && opened.botId === botId && opened.threadId === threadId
  return <div data-wide className="flex min-h-0 w-full flex-1 flex-col bg-card phone:bg-canvas">
    <PaneHead sheet={sheet} title={<span className="font-medium">Table</span>} enlarged={enlarged} onEnlarge={onEnlarge} onClose={onClose} />
    <div className="relative min-h-0 flex-1 overflow-auto">
      <ChatFiles value={{ agentId: botId, threadId }}>
        {selected ? <Fitted onEnlarge={onEnlarge}><ShownFiles value={opened.shows}><FullTable>{opened.table}</FullTable></ShownFiles></Fitted> : <SavedTable onEnlarge={onEnlarge} botId={botId} threadId={threadId} id={id} />}
      </ChatFiles>
    </div>
  </div>
}
