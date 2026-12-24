import { createContext, type ReactNode } from 'react'
import * as z from 'zod/mini'
import { Copy01Icon, Message01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { CODER_LOOK, type Bot } from '@openhut/common/bots/bot.ts'
import { replyText } from '@openhut/common/threads/reply.ts'
import { useCopy } from '@/components/copy-button'
import { Tooltip } from '@/components/ui/tooltip'
import { Feedback } from '@/components/feedback'
import { CoderMark } from '@/components/coder-mark'
import { Face } from '@/components/bot-face'
import { PersonFace } from '@/components/person-face'
import { Button } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { threadRoute } from '@/config/paths'
import { useBots } from '@/db/bots'
import { useOwner, usePeople } from '@/db/people'
import { busyNow } from '@/db/presence'
import { useDelegations, useStartThread, useThreadOn } from '@/db/threads'
import { membersOf } from '@/features/threads/components/thread-list'
import { markOf, type RowStatus, rowStatus, shownTitle, unread } from '@/features/threads/thread-row'
import { ago, personName } from '@/lib/format'
import { navigate, usePath } from '@/lib/router'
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
  const { copy, copied, feedback } = useCopy()
  const prompt = message.role === 'user'
  const text = prompt && shown ? thread.preview : replyText(message.parts)
  const reply = shown ? () => navigate(threadRoute({ botId: thread.agentId, threadId: thread.id }))
    : start.isPending ? undefined : () => start.mutate({ botId: bot.id, messageId: message.id })
  return <ReplyInThread value={reply}><div className="flex min-w-0 flex-col gap-1">
    {via && <span className={cn('-mb-1 text-xs text-mute', mine ? 'self-end' : 'ml-[38px]')}>from {via}</span>}
    {prompt && shown && children}
    <Feedback error={start.error} message="Couldn’t open the thread. Try again." />
    <div className={cn('group/msg relative -mx-3 flex min-w-0 flex-col gap-1 rounded-lg px-3 py-2', prompt && shown ? 'mt-2 -mb-2 phone:mt-0' : '-my-2', (!prompt || shown) && 'pointer-fine:hover:bg-soft phone:hover:bg-transparent')}>
      {!(prompt && shown) && children}
      {shown && <ThreadLine thread={thread} answers={prompt} />}
      <div role="group" aria-label="Message actions" className="pointer-events-none absolute -top-2 right-2 z-10 flex items-center gap-0.5 rounded-lg border border-hair bg-card p-0.5 opacity-0 shadow-lift transition-opacity group-hover/msg:pointer-events-auto group-hover/msg:opacity-100 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100 pointer-coarse:hidden phone:hidden">
        {reply && <Tooltip label="Reply in thread"><Button variant="ghost" size="icon-tight" aria-label="Reply in thread" onClick={reply}><I icon={Message01Icon} size={16} /></Button></Tooltip>}
        {text && <Tooltip label={copied ? 'Copied' : 'Copy message'}><Button variant="ghost" size="icon-tight" aria-label="Copy message" onClick={() => void copy(text)}><I icon={copied ? Tick02Icon : Copy01Icon} size={16} /></Button></Tooltip>}
      </div>
    </div>
    {!copied && feedback}
  </div></ReplyInThread>
}

function ThreadLine({ thread, answers }: { thread: SourcedThread; answers: boolean }) {
  const replies = thread.replies ?? 0
  const bots = useBots().data ?? []
  const people = usePeople().data ?? []
  const runs = useDelegations({ parentId: thread.id, enabled: !thread.replyCoders && (!!thread.activeWork || thread.status === 'working') }).data ?? []
  const href = threadRoute({ botId: thread.agentId, threadId: thread.id })
  const path = usePath()
  const open = path === href || path.startsWith(`${href}/`)
  const status = rowStatus({ thread, working: busyNow(thread.id) })
  const coders = thread.replyCoders ?? [...new Set(runs.map((run) => run.to))]
  const now = replies ? `Last reply ${ago(thread.lastReplyAt ?? thread.updatedAt)} ago` : 'Working'
  const tag = tagOf({ thread, status, needs: status !== 'stopped' && markOf({ thread, status }) === 'needs' })
  const by = replies ? thread.previewBy ?? thread.lead : thread.lead
  const speaker = bots.find((bot) => bot.id === by)
  const others = membersOf(thread).filter((id) => !answers || id !== by).flatMap((id) => bots.find((bot) => bot.id === id) ?? [])
  const count = `${replies} ${replies === 1 ? 'reply' : 'replies'}`
  const label = [`Open thread: ${shownTitle(thread.title)}`, ...coders.map((coder) => CODER_LOOK[coder].name), count, tag?.text ?? now].join(', ')
  return <a href={href} aria-current={open || undefined} aria-label={label} className={cn('flex max-w-full min-w-0 animate-bubble gap-2.5 text-ink no-underline', !answers && 'pl-[38px]')}>
    {answers && (speaker ? <Face bot={speaker} size={28} /> : <PersonFace email={by} name={people.find((each) => each.email === by)?.name || personName(by)} size={28} />)}
    <span className="flex min-w-0 flex-1 flex-col items-start">
      {answers && replies > 0 && <span className="line-clamp-2 max-w-[600px] text-base/[22px] [overflow-wrap:anywhere]">{thread.preview}</span>}
      <span className={cn('mt-1 flex h-6 max-w-full items-center gap-2 text-caption text-mute', !(answers && replies) && 'phone:h-11')}>
        {(others.length > 0 || coders.length > 0) && <span className="flex shrink-0 items-center gap-1">
          {others.slice(0, 4 - coders.length).map((bot) => <Face key={bot.id} bot={bot} size={18} />)}
          {coders.map((coder) => <CoderMark key={coder} coder={coder} size={18} />)}
        </span>}
        {replies > 0 && <span className="shrink-0 font-semibold text-hue-blue">{count}</span>}
        {tag ? <span className={cn('truncate text-xs font-medium', tag.tone)}>{tag.text}</span> : <span className="truncate">{now}</span>}
        {unread(thread) && !open && !thread.archived && <i aria-label="New" className="size-1.5 shrink-0 rounded-full bg-unread" />}
      </span>
    </span>
  </a>
}

function tagOf({ thread, status, needs }: { thread: SourcedThread; status: RowStatus; needs: boolean }) {
  if (thread.archived) return { text: 'Settled', tone: 'text-mute' }
  if (status === 'failed') return { text: 'Couldn’t finish', tone: 'text-fail' }
  return needs ? { text: 'Needs you', tone: 'text-hue-amber' } : undefined
}
