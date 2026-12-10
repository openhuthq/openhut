import { useState } from 'react'
import { Cancel01Icon, PencilEdit02Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { I } from '@/components/kit'

export type QueuedItem = { id: string; text: string }

const FOLDED = 2

// Messages sent while the agent works, on top of the progress strip: tap one to edit it, × to drop it, Send now to answer them all.
export function QueueTray({ items, onEdit, onRemove, onSendNow }: { items: QueuedItem[]; onEdit: (item: QueuedItem) => void; onRemove: (item: QueuedItem) => void; onSendNow: () => void }) {
  const [open, setOpen] = useState(false)
  if (!items.length) return null
  const shown = items.length > FOLDED && !open ? [] : items
  return <div aria-label="Queued messages" className="bg-card">
    <div className="flex h-9 items-center gap-1.5 px-3 text-[13px] text-mute">
      <Button type="button" variant="bare" className="h-full gap-1.5 aria-[expanded=false]:cursor-pointer px-0 text-[13px] font-normal text-mute" aria-expanded={shown.length > 0} onClick={() => setOpen(!open)} tabIndex={items.length > FOLDED ? 0 : -1}>
        <span className="font-medium text-ink">{items.length} queued</span>
        <span>{'\u00a0· '}{shown.length ? 'sent when this reply ends' : 'tap to see'}</span>
      </Button>
      <Button type="button" size="sm" className="ml-auto h-7 px-2.5" onClick={onSendNow}>Send now</Button>
    </div>
    {shown.map((item) => <div key={item.id} className="flex h-9 items-center gap-1 border-t border-hair pr-1.5 pl-3 text-[13.5px]">
      <Button type="button" variant="bare" title="Edit" className="h-full min-w-0 flex-1 cursor-pointer justify-start px-0 font-normal text-ink" onClick={() => onEdit(item)}><span className="truncate">{item.text}</span></Button>
      <Button type="button" variant="bare" aria-label={`Edit "${item.text}"`} className="size-8 shrink-0 cursor-pointer p-0 text-mute hover:text-ink" onClick={() => onEdit(item)}><I icon={PencilEdit02Icon} size={15} /></Button>
      <Button type="button" variant="bare" aria-label={`Remove "${item.text}"`} className="size-8 shrink-0 cursor-pointer p-0 text-mute hover:text-ink" onClick={() => onRemove(item)}><I icon={Cancel01Icon} size={15} /></Button>
    </div>)}
  </div>
}
