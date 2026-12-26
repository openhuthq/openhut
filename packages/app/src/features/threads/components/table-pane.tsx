import { useMemo, type ReactNode } from 'react'
import { renderBlockReact } from '@tanstack/markdown/react'
import { GridTableIcon } from '@hugeicons/core-free-icons'
import { PaneHead } from '@/components/window'
import { LoadingState } from '@/components/loading-state'
import { EXTENSIONS } from '@/components/markdown'
import { useThread } from '@/db/threads'
import { savedTable, type OpenTable } from '../table'
import { ChatFiles, REPLY_PARTS } from './messages'

type TableRef = { botId: string; threadId: string; id: string }

function SavedTable({ botId, threadId, id }: TableRef) {
  const thread = useThread({ botId, threadId })
  const messages = thread.data?.messages
  const table = useMemo(() => messages && savedTable(messages, id, EXTENSIONS), [messages, id])
  if (table) return renderBlockReact(table, { components: { ...REPLY_PARTS, table: FullTable } })
  if (thread.isPending || thread.isPlaceholderData) return <LoadingState icon={GridTableIcon} line="Opening table…" />
  if (thread.error) return <LoadingState failed icon={GridTableIcon} line="Couldn’t open the table" onRetry={() => void thread.refetch()} />
  return <LoadingState failed icon={GridTableIcon} line="This table is no longer in the chat" />
}

export function TablePane({ botId, threadId, id, opened, sheet, enlarged, onEnlarge, onClose }: TableRef & { opened?: OpenTable; sheet?: boolean; enlarged?: boolean; onEnlarge?: (enlarged: boolean) => void; onClose: () => void }) {
  const selected = opened?.id === id && opened.botId === botId && opened.threadId === threadId
  return <div className="flex min-h-0 w-full flex-1 flex-col bg-card phone:bg-canvas">
    <PaneHead sheet={sheet} title={<span className="font-medium">Table</span>} enlarged={enlarged} onEnlarge={onEnlarge} onClose={onClose} />
    <div className="relative min-h-0 flex-1 overflow-auto">
      <ChatFiles value={{ agentId: botId, threadId }}>
        {selected ? <FullTable>{opened.table}</FullTable> : <SavedTable botId={botId} threadId={threadId} id={id} />}
      </ChatFiles>
    </div>
  </div>
}

export function FullTable({ children }: { children: ReactNode }) {
  return <div className="msg-t table-full p-4 phone:pt-1"><div className="table-scroll phone:my-0"><table>{children}</table></div></div>
}
