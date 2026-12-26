import { useState } from 'react'
import { KanbanIcon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { StatusMark } from '@/components/status-mark'
import { Button, Press } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ago } from '@/lib/format'
import { threadRoute } from '@/config/paths'
import { navigate } from '@/lib/router'
import { botActivity } from '@openhut/common/threads/activity.ts'
import { useBotsLive } from '@/db/presence'
import { useThreads } from '@/db/threads'
import { useWork } from './api'
import { filterBoard, STATE_LABEL, STATE_MARK, type Work } from './model'

export function WorkPopover({ bot }: { bot: Bot }) {
  const [open, setOpen] = useState(false)
  const board = useBotsLive().get(bot.id)
  const working = botActivity(bot.id, board, useThreads().data ?? []).items.some(item => item.id !== bot.id)
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger render={<Button variant="ghost" size="icon" className="relative" title={working ? 'Working' : 'Work'} aria-label="Work" />}>
      <I icon={KanbanIcon} size={16} />
      {working && <span aria-hidden className="absolute top-1 right-1 size-1.5 rounded-full bg-hue-blue" />}
    </PopoverTrigger>
    <PopoverContent className="w-[360px] max-w-[calc(100vw-24px)] gap-0 p-0" align="end">
      {open && <Tasks bot={bot} close={() => setOpen(false)} />}
    </PopoverContent>
  </Popover>
}

function Tasks({ bot, close }: { bot: Bot; close: () => void }) {
  const work = useWork()
  const columns = filterBoard({ threads: work.data ?? [], filter: { agent: [bot.id], status: [] } }).filter(c => c.threads.length)
  const tasks = columns.flatMap(column => column.threads)
  return <>
    <div className="flex items-center gap-2 border-b border-hair px-4 py-3">
      <I icon={KanbanIcon} size={16} />
      <span className="text-sm font-medium">Tasks</span>
      {!!tasks.length && <span className="text-xs text-mute">{tasks.length}</span>}
    </div>
    <div className="max-h-[min(480px,65dvh)] overflow-y-auto overscroll-contain p-1">
      {work.isPending ? <p role="status" className="p-2">Loading…</p> : work.isError
        ? <Press className="p-2 text-hue-blue" onClick={() => void work.refetch()}>Reload work</Press>
        : !tasks.length && <p className="p-2 text-mute">No recent tasks</p>}
      {tasks.map(task => <TaskRow key={task.id} task={task} close={close} />)}
    </div>
  </>
}

function TaskRow({ task, close }: { task: Work; close: () => void }) {
  const state = task.progress.state
  return <Press className="flex w-full items-center gap-3 rounded-lg min-h-12 px-2.5 py-1.5 text-left hover:bg-hover" onClick={() => {
    close()
    navigate(threadRoute({ botId: task.agentId, threadId: task.id }))
  }}>
    <StatusMark mark={STATE_MARK[state]} label={STATE_LABEL[state]} size={15} className={state === 'done' ? 'text-pass' : state === 'blocked' ? 'text-hue-amber' : undefined} />
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="truncate text-sm font-medium">{task.title}</span>
      <span className="text-caption text-mute">{STATE_LABEL[state]} · {ago(task.updatedAt)} ago</span>
    </span>
  </Press>
}
