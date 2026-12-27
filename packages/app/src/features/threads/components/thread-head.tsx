import { useState, type ReactNode, type Ref } from 'react'
import { CheckmarkCircle02Icon, Tick02Icon, Loading03Icon, RefreshIcon, Undo02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { CoderMark } from '@/components/coder-mark'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { I } from '@/components/ui/icon'
import { membersOf, ThreadFaces } from '@/features/threads/components/thread-list'
import { shownTitle } from '@/features/threads/thread-row'
import { Face } from '@/components/bot-face'
import { botPath } from '@/config/paths'
import { useSettle, useSettlementProblems, type ThreadWithMessages } from '@/db/threads'
import { PLATFORM_WORD, placeName, type SourcedThread } from '@/lib/places'
import { PlaceIcon } from '@/components/place-icon'
import { Feedback } from '@/components/feedback'
import { cn } from '@/lib/utils'
import { running, settlementTarget } from '@/db/settle'
import { mainTask } from '@openhut/common/threads/activity.ts'
import { busyNow, useBotPose, useBotsLive } from '@/db/presence'
import { coderOf } from '@/features/threads/rows'

export function HeadIcon({ icon, label, active, badge, onClick, ref }: { ref?: Ref<HTMLButtonElement>; icon: IconSvgElement; label: string; active: boolean; badge?: ReactNode; onClick: () => void }) {
  return <Tooltip label={label}><Button size="icon" variant="ghost" ref={ref} aria-label={label} title={label} aria-pressed={active} onClick={onClick} className="phone:[&_svg]:size-5">
    <I icon={icon} size={15} />{badge}
  </Button></Tooltip>
}

export function ThreadHead({ thread, phone }: { thread: ThreadWithMessages; phone: boolean }) {
  const coder = coderOf(thread.messages)
  const title = shownTitle(thread.title)
  const icon = coder || thread.replyCoders?.[0]
  const review = !thread.archived && !thread.activeWork && thread.progress?.state === 'in_review'
  return <span className="flex min-w-0 items-center gap-2 px-2 py-1 text-sm font-medium text-ink">
    {icon ? <CoderMark coder={icon} size={19} /> : phone && <ThreadFaces ids={membersOf(thread)} size={24} />}
    <span title={title} className="truncate leading-5 select-text">{title}</span>
    {review && <span className="shrink-0 text-caption text-hue-green">In review</span>}
  </span>
}

export function ThreadAction({ thread, onDone, onReopen }: { thread: SourcedThread | ThreadWithMessages; onDone?: () => void; onReopen?: () => void }) {
  const settle = useSettle('chat:' + thread.id)
  const issue = useSettlementProblems().find(item => item.thread.id === thread.id)
  const [pending, setPending] = useState(false)
  const board = useBotsLive().get(thread.agentId)
  // A task can't stop the Main turn that owns it.
  if (mainTask(board) === thread.id) return null
  if (!settlementTarget(thread) || ('messages' in thread && coderOf(thread.messages)) || thread.readOnly) return null
  const working = running(thread, busyNow(thread.id))
  const blocked = !thread.archived && !issue?.unknown && !working && (thread.waiting || thread.status === 'needs')
  if (blocked && !pending) return null
  const change = async () => {
    if (pending || blocked) return
    setPending(true)
    try {
      const path = location.pathname
      const outcome = await settle({ threads: [thread], settled: issue?.unknown ? issue.settled : !thread.archived, stop: working, retry: issue?.operation, checkOnly: !!issue?.unknown })
      const saved = outcome.confirmed[0]
      if (saved && path === location.pathname) {
        if (saved.archived) onDone?.()
        else onReopen?.()
      }
    } finally { setPending(false) }
  }
  const label = pending ? working ? 'Stopping…' : 'Saving…' : issue?.unknown ? 'Check status' : thread.archived ? 'Reopen' : working ? 'Stop and settle' : 'Mark as done'
  const hint = pending ? label
    : issue?.unknown ? 'Check whether the change was saved'
    : thread.archived ? 'Show this thread in your lists again'
    : working ? 'Stop the work and hide this thread from your lists. A new reply brings it back.'
    : 'Hide this thread from your lists. A new reply brings it back.'
  const icon = pending ? Loading03Icon : issue?.unknown ? RefreshIcon : thread.archived ? Undo02Icon : Tick02Icon
  return <span className="flex min-w-0 items-center gap-2 text-caption text-mute">
    {thread.archived && !issue?.unknown && <span className="flex items-center gap-1 phone:hidden"><I icon={CheckmarkCircle02Icon} className="text-pass" />Done</span>}
    <Tooltip label={hint}>
      <Button variant={onReopen ? 'ghost' : 'secondary'} size="sm" aria-description={hint} aria-disabled={blocked || pending} aria-busy={pending} onClick={() => void change()}>
        {!onReopen && <I icon={icon} className={cn(pending && 'motion-safe:animate-spin')} />}
        {label}
      </Button>
    </Tooltip>
    {issue && !issue.unknown && <Feedback error message="Couldn’t save. Try again." />}
  </span>
}

export function ContinueBar({ thread }: { thread: SourcedThread }) {
  const place = thread.place
  const where = place ? PLATFORM_WORD[place.platform] ?? place.platform : 'the other app'
  return <div className="shrink-0 px-8 pb-5 phone:px-3 phone:pb-3">
    <div className="mx-auto flex max-w-[840px] items-center gap-2.5 rounded-xl bg-sidebar py-2.5 pr-2.5 pl-3.5 text-sm text-body phone:flex-wrap">
      {place && <PlaceIcon platform={place.platform} size={16} />}
      <span className="min-w-0 flex-1">This conversation continues in {place?.chat_name ? placeName(place) : where}</span>
      {thread.continueUrl && <Button variant="secondary" size="sm" href={thread.continueUrl} target="_blank" rel="noreferrer">Open in {where}<span className="text-xs text-mute">↗</span></Button>}
    </div>
  </div>
}

export function PanelButton({ bot }: { bot: Bot }) {
  const pose = useBotPose(bot)
  return <Tooltip label="Bot settings"><a href={botPath({ botId: bot.id, dialog: 'setup', detail: 'general' })} aria-label={`Open ${bot.name}’s settings`} className="absolute top-1.5 left-1/2 flex h-8 max-w-[50%] -translate-x-1/2 items-center gap-2 rounded-lg border-[0.5px] border-hair bg-card px-2.5 text-caption font-medium text-ink no-underline hover:bg-hover phone:hidden">
    <Face bot={bot} state={pose} size={22} snug /><span className="truncate">{bot.name}</span><span className="shrink-0 text-xs text-mute">Main chat</span>
  </a></Tooltip>
}
