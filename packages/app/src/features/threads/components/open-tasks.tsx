import { useState } from 'react'
import { Press } from '@/components/ui/button'
import { threadRoute } from '@/config/paths'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { WorkingFace } from '@/features/threads/components/live'
import { navigate } from '@/lib/router'

type Item = { id: string; title: string; detail: string }

export function OpenTasks({ bot, items }: { bot: Bot; items: Item[] }) {
  const botId = bot.id
  const [shown, setShown] = useState(false)
  const tasks = items.filter((item) => item.id !== botId)
  if (!tasks.length) return null
  const open = (id: string) => navigate(threadRoute({ botId, threadId: id }))
  const many = tasks.length > 1
  return <div className="flex min-w-0 flex-col gap-1">
    <Press aria-expanded={many ? shown : undefined} title={many ? undefined : tasks[0].title} className="flex min-h-[22px] min-w-0 items-center gap-2 self-start text-sm text-ink phone:min-h-11 phone:text-base/[20px]" onClick={() => many ? setShown(!shown) : open(tasks[0].id)}>
      <WorkingFace bot={bot} /><span role="status" className="shimmer truncate">{many ? `Waiting for ${tasks.length} tasks to finish` : 'Waiting for 1 task to finish'}</span>
    </Press>
    {many && shown && tasks.map((task) => <Press key={task.id} className="flex max-w-full min-w-0 items-center gap-2 self-start py-1 pl-10 text-left text-sm hover:text-hue-blue phone:min-h-11" onClick={() => open(task.id)}>
      <span className="truncate">{task.title}</span><span className="truncate text-caption text-mute">{task.detail}</span>
    </Press>)}
  </div>
}
