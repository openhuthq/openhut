import type { ReactNode } from 'react'
import * as z from 'zod/mini'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { scheduleOf } from '@openhut/common/routines/schedule.ts'
import { workLine } from '@openhut/common/threads/destination.ts'
import { useOwner, usePersonName } from '@/db/people'
import { namesLine, usePresence } from '@/db/presence'
import { routines } from '@/db/routines'
import { Details } from '@/features/threads/components/details'
import { LiveLine } from '@/features/threads/components/live'
import type { BotMessage } from '@/features/threads/components/messages'
import { ReplyButton } from '@/features/threads/components/reply'
import { RunCard } from '@/features/threads/components/run-card'
import { messageSource } from '@/features/threads/message-source'
import { routineOf } from '@/features/threads/rows'
import { shownTitle } from '@/features/threads/thread-row'
import type { SourcedThread } from '@/lib/places'
import { cn } from '@/lib/utils'

const Meta = z.object({ by: z.optional(z.string()), mainWork: z.optional(z.string()) })

const PREVIEW_MAX = 200

type Labels = { bot: Bot; message: BotMessage; late?: SourcedThread; turned: boolean; askers: string[] }

export function MessageThread({ work, details, live, other, linked, children, ...labels }: Labels & { work?: SourcedThread; details: SourcedThread[]; live: boolean; other: boolean; linked: boolean; children: ReactNode }) {
  const { bot, message } = labels
  const { mainWork } = z.safeParse(Meta, message.metadata).data ?? {}
  const runs = mainWork || details.length || live ? [] : message.parts.flatMap((part) => part.type === 'data-runs' ? part.data : [])
  const reply = message.role === 'assistant' && !live
  const saved = message.role === 'user' && !work && details.find((task) => task.replies && task.preview)
  const indent = other || (message.role === 'user' && !saved && !!messageSource(message.metadata))
  const start = other ? 'left-8' : '-left-1.5'
  return <div className="group/said relative flex min-w-0 flex-col gap-1">
    {(labels.turned || labels.late || labels.askers.length > 0 || routineOf(message)) && <Label {...labels} indent={other} />}
    {children}
    {saved && <p className="mt-4 mb-0 text-sm text-pretty wrap-anywhere">{saved.preview}{saved.preview.length === PREVIEW_MAX && '…'}</p>}
    {runs.length > 0 && <div className={cn('mt-1 flex flex-col gap-2', indent && 'pl-[38px]')}>{runs.map((run) => <RunCard key={run.id} botId={bot.id} run={run} />)}</div>}
    {work || details.length
      ? <div className={cn('flex min-w-0 flex-wrap items-center gap-x-3', message.role === 'user' && !saved && 'mt-2.5', indent && 'pl-[38px]')}>
        {work && <TaskLine bot={bot} task={work} />}
        {details.map((task) => <Details key={task.id} task={task} />)}
        {reply && <ReplyButton message={message} />}
      </div>
      : reply && <ReplyButton message={message} className={cn('absolute top-full', linked ? 'right-0' : start)} />}
  </div>
}

function TaskLine({ bot, task }: { bot: Bot; task: SourcedThread }) {
  const { step } = usePresence(task.id).agent
  const line = workLine({ thread: task, step, nameOf: usePersonName() })
  return line && <LiveLine bot={bot} threadId={task.id} line={line} />
}

function Label({ bot, message, late, turned, askers, indent }: Labels & { indent: boolean }) {
  const me = useOwner()
  const named = usePersonName()
  const nameOf = (email: string) => email === me ? 'you' : named(email)
  const asked = late && (z.safeParse(Meta, message.metadata).data?.by ?? late.startedBy)
  const id = routineOf(message)
  const routine = routines.use(bot.id, { enabled: bot.canEdit }).data?.find((each) => each.id === id)
  const words = [
    turned && bot.name,
    late && shownTitle(late.title),
    asked && `asked by ${nameOf(asked)}`,
    id && (routine ? routine.name : 'Routine'),
    routine?.cron && scheduleOf({ cron: routine.cron, zone: routine.zone }),
    !late && askers.length > 0 && `Answer to ${namesLine(askers.map(nameOf))}`,
  ].filter(Boolean).join(' · ')
  return words && <span title={words} className={cn('truncate text-xs text-mute', indent && 'pl-[38px]')}>{words}</span>
}
