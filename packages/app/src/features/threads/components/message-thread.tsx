import { createContext, type ReactNode } from 'react'
import * as z from 'zod/mini'
import { ArrowRight01Icon, Loading03Icon, Message01Icon } from '@hugeicons/core-free-icons'
import { CODER_LOOK, type Bot } from '@openhut/common/bots/bot.ts'
import { Feedback } from '@/components/feedback'
import { Face, FaceStack } from '@/components/bot-face'
import { PersonFace } from '@/components/person-face'
import { Button } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { threadRoute } from '@/config/paths'
import { useBots } from '@/db/bots'
import { useOwner, usePeople } from '@/db/people'
import { busyNow, useBotsLive } from '@/db/presence'
import { useDelegations, useStartThread, useThreadOn } from '@/db/threads'
import { membersOf } from '@/features/threads/components/thread-list'
import { markOf, type RowStatus, rowStatus, shownTitle, unread } from '@/features/threads/thread-row'
import { ago, personName } from '@/lib/format'
import { usePath } from '@/lib/router'
import type { SourcedThread } from '@/lib/places'
import { cn } from '@/lib/utils'
import type { BotMessage } from '@/features/threads/components/messages'

const Sent = z.object({ via: z.optional(z.string()), author: z.optional(z.string()) })

export const ReplyInThread = createContext<(() => void) | undefined>(undefined)

export function MessageThread({ bot, message, children }: { bot: Bot; message: BotMessage; children: ReactNode }) {
  const thread = useThreadOn({ botId: bot.id, messageId: message.id })
  const shown = thread && (!!thread.replies || !!thread.activeWork || thread.status === 'needs')
  const { via, author } = z.safeParse(Sent, message.metadata).data ?? {}
  const me = useOwner()
  const start = useStartThread()
  const mine = message.role === 'user' && (!author || author === me)
  const reply = shown || start.isPending ? undefined : () => start.mutate({ botId: bot.id, messageId: message.id })
  return <ReplyInThread value={reply}><div className="group/msg relative flex min-w-0 flex-col gap-1">
    {via && <span className={cn('-mb-1 text-xs text-mute', mine ? 'self-end' : 'ml-[38px]')}>from {via}</span>}
    {children}
    <Feedback error={start.error} message="Couldn’t open the thread. Try again." />
    {shown && <ThreadLine thread={thread} answers={message.role === 'user'} />}
    {reply && <Button variant="float" size="xs" onClick={reply} className={cn('absolute z-[1] h-7 gap-1.5 rounded-full px-2.5 text-xs opacity-0 transition-opacity group-hover/msg:opacity-100 focus-visible:opacity-100 pointer-coarse:hidden', mine ? 'right-0 -bottom-7' : '-bottom-7 left-[38px]')}><I icon={Message01Icon} size={14} />Reply in thread</Button>}
  </div></ReplyInThread>
}

function ThreadLine({ thread, answers }: { thread: SourcedThread; answers: boolean }) {
  const replies = thread.replies ?? 0
  const boards = useBotsLive()
  const bots = useBots().data ?? []
  const people = usePeople().data ?? []
  const runs = useDelegations({ parentId: thread.id, enabled: !!thread.activeWork || thread.status === 'working' }).data ?? []
  const href = threadRoute({ botId: thread.agentId, threadId: thread.id })
  const path = usePath()
  const open = path === href || path.startsWith(`${href}/`)
  const status = rowStatus({ thread, working: busyNow(thread.id) })
  const run = runs.find((each) => each.state === 'working')
  const busy = thread.members.flatMap((id) => boards.get(id)?.threads.find((each) => each.id === thread.id)?.agent ?? []).find((agent) => agent.state !== 'idle')
  const now = run ? CODER_LOOK[run.to].name : busy && 'Working'
  const step = run ? run.steps?.now ?? run.title : busy?.step
  const tag = tagOf({ thread, status, needs: status !== 'stopped' && markOf({ thread, status }) === 'needs' })
  const by = replies ? thread.previewBy ?? thread.lead : thread.lead
  const speaker = bots.find((bot) => bot.id === by)
  const others = membersOf(thread).filter((id) => !answers || id !== by).flatMap((id) => bots.find((bot) => bot.id === id) ?? [])
  return <a href={href} aria-current={open || undefined} aria-label={`Open thread: ${shownTitle(thread.title)}, ${replies} ${replies === 1 ? 'reply' : 'replies'}, ${tag?.text ?? now ?? `last ${ago(thread.updatedAt)} ago`}`} className={cn('group/line flex max-w-full min-w-0 animate-bubble gap-2.5 text-ink no-underline', answers ? 'mt-2' : 'pl-[38px]')}>
    {answers && (speaker ? <Face bot={speaker} size={28} /> : <PersonFace email={by} name={people.find((each) => each.email === by)?.name || personName(by)} size={28} />)}
    <span className="flex min-w-0 flex-1 flex-col items-start">
      {answers && replies > 0 && <span className="line-clamp-2 max-w-[600px] pt-0.5 text-base [overflow-wrap:anywhere]">{thread.preview}</span>}
      <span className={cn('-ml-2 flex h-7 max-w-[calc(100%+8px)] items-center gap-2.5 rounded-lg px-2 text-caption text-mute transition-colors group-hover/line:bg-hover', open && 'bg-hover', !(answers && replies) && 'phone:h-11')}>
        {others.length > 0 && <FaceStack size={18} max={4} label={others.map((bot) => bot.name).join(', ')} faces={others.map((bot) => ({ key: bot.id, name: bot.name, face: <Face bot={bot} size={18} /> }))} />}
        {replies > 0 && <span className={cn('shrink-0 font-medium', !thread.archived && 'text-hue-blue')}>{replies} {replies === 1 ? 'reply' : 'replies'}</span>}
        {tag && <span className={cn('shrink-0 rounded-full border border-current/40 px-2 text-xs/5 font-medium', tag.tone)}>{tag.text}</span>}
        {!tag && now && <span title={step} className="flex min-w-0 items-center gap-1.5"><I icon={Loading03Icon} size={14} className="shrink-0 animate-spin motion-reduce:animate-none" /><span className="truncate">{now}</span></span>}
        {!tag && !now && <span className="shrink-0">{ago(thread.updatedAt)}</span>}
        {unread(thread) && !open && !thread.archived && <i aria-label="New" className="size-1.5 shrink-0 rounded-full bg-unread" />}
        <I icon={ArrowRight01Icon} size={14} className="-ml-1 shrink-0 opacity-0 transition-opacity group-hover/line:opacity-100 pointer-coarse:hidden" />
      </span>
    </span>
  </a>
}

function tagOf({ thread, status, needs }: { thread: SourcedThread; status: RowStatus; needs: boolean }) {
  if (thread.archived) return { text: 'Settled', tone: 'text-mute' }
  if (status === 'failed') return { text: 'Couldn’t finish', tone: 'text-fail' }
  return needs ? { text: 'Needs you', tone: 'text-hue-amber' } : undefined
}
