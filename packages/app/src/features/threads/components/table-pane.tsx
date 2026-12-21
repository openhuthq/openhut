import { type ReactNode } from 'react'
import { GridTableIcon } from '@hugeicons/core-free-icons'
import { PaneHead } from '@/components/window'
import { LoadingState } from '@/components/loading-state'

export const TABLE_PREFIX = 'table:'

// shortcut: tables live in memory, so one open in the pane is gone after a reload; keep them by message id if people miss it.
const TABLES = new Map<string, ReactNode>()

export function keepTable({ text, table }: { text: string; table: ReactNode }): string {
  let hash = 0
  for (const char of text) hash = Math.imul(hash, 31) + char.charCodeAt(0) | 0
  const id = (hash >>> 0).toString(36)
  TABLES.set(id, table)
  return id
}

export function TablePane({ id, sheet, enlarged, tabs, onEnlarge, onClose }: { id: string; sheet?: boolean; enlarged?: boolean; tabs?: ReactNode; onEnlarge?: (enlarged: boolean) => void; onClose: () => void }) {
  const table = TABLES.get(id)
  return <div className="flex min-h-0 w-full flex-1 flex-col bg-card phone:bg-canvas">
    <PaneHead sheet={sheet} tabs={tabs} title={<span className="font-medium">Table</span>} enlarged={enlarged} onEnlarge={onEnlarge} onClose={onClose} />
    <div className="relative min-h-0 flex-1 overflow-auto">
      {table
        ? <FullTable>{table}</FullTable>
        : <LoadingState failed icon={GridTableIcon} line="This table isn’t open anymore" sub="Open it again from the chat." />}
    </div>
  </div>
}

export function FullTable({ children }: { children: ReactNode }) {
  return <div className="msg-t table-full p-4 phone:pt-1"><div className="table-scroll phone:my-0"><table>{children}</table></div></div>
}
