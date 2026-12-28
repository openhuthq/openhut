import { CODER_LOOK } from '@openhut/common/bots/coder.ts'
import { CoderMark } from '@/components/coder-mark'
import { activityPreview } from '@openhut/common/threads/activity.ts'
import type { BotMessage } from './messages'
import { createContext, type ReactNode } from 'react'
import { messageSource } from '@/features/threads/message-source'
import { SourceLine } from '@/features/threads/components/message-source'
import { ThreadAction } from '@/features/threads/components/thread-head'
import { ArrowRight01Icon, Plug01Icon, Message01Icon, PanelRightIcon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { threadPreview } from '@/features/threads/run-activity'
import { isAppBuild, replyText } from '@openhut/common/threads/reply.ts'
import { threadActivity } from '@openhut/common/threads/destination.ts'
import { Face } from '@/components/bot-face'
import { PersonFace } from '@/components/person-face'
import { Press } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { Glyph } from '@/components/glyph'
import { useTeamApps } from '@/db/team-apps'
import { artifactPath, threadRoute } from '@/config/paths'
import { useBots } from '@/db/bots'
import { useIsAdmin, usePeople } from '@/db/people'
import { busyNow } from '@/db/presence'
import { membersOf } from '@/features/threads/components/thread-list'
import { markOf, type RowStatus, rowStatus, shownTitle, unread } from '@/features/threads/thread-row'
import { ago, personName } from '@/lib/format'
import { navigate, usePath } from '@/lib/router'
import type { SourcedThread } from '@/lib/places'
import { cn } from '@/lib/utils'

export const SourceMessage = createContext(false)

export const ReplyInThread = createContext<(() => void) | undefined>(undefined)

export function MessageThread({ bot, message, children, select, thread }: { thread?: SourcedThread; select: (id: string) => void; bot: Bot; message: BotMessage; children: ReactNode }) {
  const shown = thread && (thread.progress || thread.archived || !!thread.replies || !!thread.activeWork || thread.status === 'needs')
  const source = message.role === 'user' && messageSource(message.metadata, thread?.origin)
  const prompt = message.role === 'user'
  const reply = shown ? () => navigate(threadRoute({ botId: thread.agentId, threadId: thread.id })) : undefined
  if (source && source.kind === 'MCP' && thread && isAppBuild(replyText(message.parts))) {
    return <BuildRow thread={thread} client={source.name} />
  }
  if (source && thread && thread.source !== 'app' && message.parts.every(part => part.type === 'text')) {
    return <SourceGroup bot={bot} source={source} thread={thread} title={replyText(message.parts)} />
  }
  const grouped = prompt && shown && thread.source === 'app' && (thread.progress || thread.replyCoders?.length)
  const content = source ? <SourceMessage value={true}>{children}</SourceMessage> : children
  return <ReplyInThread value={reply}><div className="relative flex min-w-0 flex-col gap-1">
    {source && <SourceLine source={source} at={thread?.createdAt} title={replyText(message.parts)} />}
    <div className={cn('flex min-w-0 flex-col gap-1', source && 'ml-3.5 border-l border-mid pl-6')}>
      {content}
      {grouped && thread ? <SourceGroup bot={bot} thread={thread} title={replyText(message.parts)} />
        : shown && <ThreadLine thread={thread} answers={prompt} />}
      {!grouped && shown && prompt && !thread.archived && <Press className="self-start py-1 text-caption text-hue-blue" onClick={() => select(thread.id)}>Follow up</Press>}
    </div>
  </div></ReplyInThread>
}

function ThreadLine({ thread, answers }: { thread: SourcedThread; answers: boolean }) {
  const replies = thread.replies ?? 0
  const bots = useBots().data ?? []
  const people = usePeople().data ?? []
  const href = threadRoute({ botId: thread.agentId, threadId: thread.id })
  const path = usePath()
  const open = path === href || path.startsWith(`${href}/`)
  const status = rowStatus({ thread, working: busyNow(thread.id) })
  const now = thread.archived ? 'Done' : threadActivity(thread) ?? (replies ? `Last reply ${ago(thread.lastReplyAt ?? thread.updatedAt)} ago` : 'Working')
  const tag = tagOf({ thread, status, needs: status !== 'stopped' && markOf({ thread, status }) === 'needs' })
  const { text, by } = threadPreview(thread)
  const speaker = bots.find((bot) => bot.id === by)
  const others = membersOf(thread).filter((id) => id !== thread.lead && (!answers || id !== by)).flatMap((id) => bots.find((bot) => bot.id === id) ?? [])
  const count = `${replies} ${replies === 1 ? 'reply' : 'replies'}`
  const label = [`Open thread: ${shownTitle(thread.title)}`, count, tag?.text ?? now].join(', ')
  return <div className={cn('relative flex min-w-0 animate-bubble items-start gap-2.5', open && 'w-fit max-w-full rounded-lg bg-picked ring-[6px] ring-picked')}>
    {answers && by !== thread.lead && (speaker ? <Face bot={speaker} size={28} /> : <PersonFace email={by} name={people.find((each) => each.email === by)?.name || personName(by)} size={28} />)}
    <span className="flex min-w-0 flex-1 flex-col items-start">
      {answers && thread.progress && thread.progress.state !== 'blocked' && !thread.archived && <span className="line-clamp-2 text-caption text-mute">{thread.progress.waitingOn || thread.progress.steps.find(step => !step.done)?.text}</span>}
      {answers && text && <span className="line-clamp-2 max-w-[600px] text-sm text-body [overflow-wrap:anywhere]">{text}</span>}
      <span className="flex max-w-full flex-wrap items-center gap-x-2">
        <a href={href} aria-current={open || undefined} aria-label={label} className="flex h-7 min-w-0 max-w-full items-center gap-2 text-caption text-mute no-underline after:absolute after:inset-0 phone:min-h-10">
          {others.length > 0 && <span className="flex shrink-0 items-center gap-1">
            {others.slice(0, 4).map((bot) => <Face key={bot.id} bot={bot} size={18} />)}
          </span>}
          {(replies > 0 || thread.archived) && <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-hue-blue">{count}<I icon={open ? PanelRightIcon : ArrowRight01Icon} size={14} /></span>}
          {open ? <span className="truncate text-xs">Viewing thread</span> : tag ? <span className={cn('truncate text-xs font-medium', tag.tone)}>{tag.text}</span> : !thread.archived && <span className="truncate">{now}</span>}
          {unread(thread) && !open && !thread.archived && <i aria-label="New" className="size-1.5 shrink-0 rounded-full bg-unread" />}
        </a>
        {thread.archived && !open && <span className="relative"><ThreadAction thread={thread} onReopen={() => navigate(href)} /></span>}
      </span>
    </span>
  </div>
}

function tagOf({ thread, status, needs }: { thread: SourcedThread; status: RowStatus; needs: boolean }) {
  if (thread.archived) return undefined
  if (thread.progress?.state === 'blocked') return { text: 'Paused', tone: 'text-mute' }
  if (status === 'failed') return { text: 'Couldn’t finish', tone: 'text-fail' }
  return needs ? { text: 'Waiting for input', tone: 'text-hue-amber' } : undefined
}

function SourceGroup({ bot, thread, source, title }: { bot: Bot; thread: SourcedThread; source?: NonNullable<ReturnType<typeof messageSource>>; title: string }) {
  const state = thread.progress?.state
  const coder = thread.replyCoders?.[0]
  const label = thread.archived ? 'Settled' : thread.activeWork ? 'Working' : state === 'blocked' ? 'Paused' : state === 'needs_you' ? 'Waiting for input' : state === 'in_review' ? 'In review' : state === 'done' ? 'Finished' : 'Activity'
  const step = thread.milestones?.[0]
  const detail = thread.activeWork ? step ? `${step.done}/${step.total} · ${step.now}` : thread.progress?.steps.find(s => !s.done)?.text || thread.preview
    : thread.progress?.waitingOn || activityPreview(thread)
  const href = threadRoute({ botId: bot.id, threadId: thread.id })
  const heading = shownTitle(source ? title || thread.title : thread.title)
  return <Press onClick={() => navigate(href)}
    className={cn(!source && 'mt-3', 'group/activity flex min-w-0 max-w-full flex-col items-stretch gap-2 self-start rounded-none py-1 text-left')}>
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-mute">
      {source ? <SourceLine source={source} at={thread.source === 'routine' ? thread.lastReplyAt ?? thread.createdAt : thread.createdAt} title={heading} linked={false} /> : <>
        <span className="grid w-7 shrink-0 place-items-center">{coder ? <CoderMark coder={coder} size={19} /> : <I icon={Message01Icon} size={18} />}</span>
        <span className="text-sm font-medium text-ink">{coder ? CODER_LOOK[coder].name : bot.name}</span>
      </>}
      {label !== 'Activity' && <span className={cn('inline-flex shrink-0 items-center gap-1', label === 'Working' && 'font-medium text-hue-blue', label === 'In review' && 'font-medium text-hue-green')}>
        {(state === 'done' || thread.archived) && <I icon={Tick02Icon} size={14} className="text-pass" />}{label}
      </span>}
      {!source && <span className="text-xs">{ago(thread.updatedAt)} ago</span>}
      {unread(thread) && <span className="size-1.5 shrink-0 rounded-full bg-unread" aria-label="New" />}
    </span>
    <span className="ml-[13px] flex min-w-0 max-w-[68ch] flex-col gap-1.5 border-l-2 border-mid pl-[21px] transition-colors group-hover/activity:border-mute group-focus-visible/activity:border-mute">
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="line-clamp-2 text-sm font-medium text-ink wrap-anywhere">{heading}</span>
        <I icon={ArrowRight01Icon} size={14} className="shrink-0 text-mute group-hover/activity:text-ink" />
      </span>
      {detail && detail !== heading && detail !== title && <span className="line-clamp-2 text-sm text-body wrap-anywhere">{detail}</span>}
      {!!thread.replies && (thread.replies > 1 || thread.source === 'routine') && <span className="text-caption text-hue-blue">{thread.replies === 1 ? '1 reply' : `${thread.replies} replies`}</span>}
    </span>
  </Press>
}


function BuildRow({ thread, client }: { thread: SourcedThread; client: string }) {
  const admin = useIsAdmin()
  const page = thread.replyArtifact
  const list = useTeamApps(admin && !!page).data
  const app = list?.apps.find(a => a.artifact === page?.id && a.bot === thread.agentId)
  const live = app && app.live === app.version
  const t3 = /\bt3\s*code\b/i.test(client)
  const status = thread.activeWork ? 'Building…' : live ? 'Published' : app ? 'Draft' : page ? 'Preview' : 'View thread'
  return <div className="flex min-w-0 flex-wrap items-center gap-3 py-1">
    <Press onClick={() => navigate(threadRoute({ botId: thread.agentId, threadId: thread.id }))} className="flex min-w-36 flex-1 items-center gap-3 text-left">
      {t3 ? <Glyph name="t3code" size={32} /> : <I icon={Plug01Icon} size={22} />}
      <span className="grid min-w-0">
        <span className="truncate font-medium">{page?.title || 'Team app'}</span>
        <span className="truncate text-caption text-mute">{t3 ? 'T3 Code' : client} · {status}</span>
      </span>
    </Press>
    {live && list?.base ? <a className="py-2 text-sm text-hue-blue" href={'https://' + app.slug + '.' + list.base} target="_blank" rel="noopener noreferrer">Open app</a>
      : page && <Press className="py-2 text-sm text-hue-blue" onClick={() => navigate(artifactPath({ botId: thread.agentId, threadId: thread.agentId, artifactId: page.id }))}>Preview</Press>}
    {app && <Press className="rounded-lg bg-soft px-3 py-2 text-sm font-medium" onClick={() => navigate('/work?open=team-apps&id=' + encodeURIComponent(app.id))}>{live ? 'Manage' : 'Publish'}</Press>}
  </div>
}
