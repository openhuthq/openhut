import { useRef, useState, type ReactNode, type Ref } from 'react'
import { CheckmarkCircle02Icon, Clock01Icon, Loading03Icon, RefreshIcon, Undo02Icon, WebhookIcon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { CODER_LOOK, type Bot } from '@openhut/common/bots/bot.ts'
import { CoderMark } from '@/components/coder-mark'
import { Button, Press } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { I } from '@/components/ui/icon'
import { useOwner, usePeople } from '@/db/people'
import { personName } from '@/lib/format'
import { membersOf, RenameField, ThreadFaces } from '@/features/threads/components/thread-list'
import { shownTitle } from '@/features/threads/thread-row'
import { useBots } from '@/db/bots'
import { Face } from '@/components/bot-face'
import { botPath } from '@/config/paths'
import { useRenameThread, useSettle, useSettlementProblems, type ThreadWithMessages } from '@/db/threads'
import { PLATFORM_WORD, placeName, sourceOf, type SourcedThread } from '@/lib/places'
import { PlaceIcon } from '@/components/place-icon'
import { Feedback } from '@/components/feedback'
import { cn } from '@/lib/utils'
import { running, settlementTarget } from '@/db/settle'
import { busyNow, namesLine, useBotPose } from '@/db/presence'
import { coderOf, leadAsked } from '@/features/threads/rows'
import type { PanelToggle } from '@/features/threads/components/chat'

export function HeadIcon({ icon, label, active, badge, onClick, ref }: { ref?: Ref<HTMLButtonElement>; icon: IconSvgElement; label: string; active: boolean; badge?: ReactNode; onClick: () => void }) {
  return <Tooltip label={label}><Button size="icon" variant="ghost" ref={ref} aria-label={label} title={label} aria-pressed={active} onClick={onClick} className="phone:[&_svg]:size-5">
    <I icon={icon} size={15} />{badge}
  </Button></Tooltip>
}

export function ThreadHead({ thread, phone, compact = false }: { thread: ThreadWithMessages; phone: boolean; compact?: boolean }) {
  const renameButton = useRef<HTMLButtonElement>(null)
  const [renaming, setRenaming] = useState(false)
  const rename = useRenameThread(thread)
  const bots = useBots().data
  const people = usePeople().data
  const me = useOwner()
  const ids = membersOf(thread)
  const names = ids.flatMap((id) => bots?.find((each) => each.id === id)?.name ?? [])
  const crewed = leadAsked({ said: thread.messages, lead: thread.lead }) ? `${names[0]} leads, with ${namesLine(names.slice(1))}` : `${namesLine(names.slice(1))}, with ${names[0]}`
  const coder = coderOf(thread.messages)
  const team = names.length > 1 ? crewed : names[0]
  const crew = coder ? CODER_LOOK[coder].name : team
  const faces = (size: 24 | 40) => coder ? <CoderMark coder={coder} size={size} /> : <ThreadFaces ids={ids} size={size} />
  const starter = thread.startedBy && (thread.startedBy === me ? 'you' : people?.find((person) => person.email === thread.startedBy)?.name ?? personName(thread.startedBy))
  const done = (title: string | null) => {
    setRenaming(false)
    const focusTitle = () => renameButton.current?.focus({ preventScroll: true })
    if (phone) requestAnimationFrame(focusTitle)
    else if (document.activeElement instanceof HTMLInputElement) {
      // A dialog restores focus to its popup for one frame when the field unmounts.
      const popup = document.activeElement.closest('[role=dialog]')
      requestAnimationFrame(() => {
        if (!popup && document.activeElement === document.body) focusTitle()
        if (popup) requestAnimationFrame(() => { if (document.activeElement === popup) focusTitle() })
      })
    }
    if (title) rename.mutate(title, { onError: () => setRenaming(true) })
    else rename.reset()
  }
  const title = rename.isPending ? rename.variables : shownTitle(thread.title)
  if (compact) return <span className="flex min-w-0 flex-1 items-center gap-2 text-caption text-mute">
    {faces(24)}<span className="min-w-0 truncate">{crew}</span>
    <SourceChip thread={thread} /><ThreadAction thread={thread} />
  </span>
  return <span className="absolute top-3 left-1/2 flex w-[min(560px,60%)] -translate-x-1/2 flex-col items-center gap-1 phone:static phone:max-w-full phone:w-auto phone:min-w-0 phone:translate-x-0">
    {phone && <Press ref={renameButton} title="Rename" onClick={() => setRenaming(true)} className="hidden h-11 max-w-full min-w-0 items-center gap-2 rounded-md px-2 text-base font-semibold text-ink hover:bg-hover phone:flex phone:justify-center">{faces(24)}<span className="truncate">{title}</span></Press>}
    <span className="contents phone:hidden">{faces(40)}</span>
    {renaming
      ? <RenameField title={thread.title} draft={rename.isError ? rename.variables : undefined} error={rename.isError ? 'Name wasn’t saved. Try again.' : undefined} onDone={done} className="h-8 max-w-[420px] text-center text-base font-semibold" />
      : !phone && <Press ref={renameButton} title="Rename" onClick={() => setRenaming(true)} className="h-8 max-w-full rounded-md px-2 text-base font-semibold text-ink hover:bg-hover phone:hidden"><span className="min-w-0 truncate">{title}</span></Press>}
    <span className="flex max-w-full min-w-0 items-center gap-1.5 text-caption text-mute phone:hidden">
      <span className="truncate">{[crew, starter && `started by ${starter}`].filter(Boolean).join(' · ')}</span>
      {!phone && <ThreadAction thread={thread} />}
      <SourceChip thread={thread} />
    </span>
  </span>
}

export const SOURCE_ICON = { webhook: WebhookIcon, routine: Clock01Icon }

function SourceChip({ thread }: { thread: SourcedThread }) {
  const source = sourceOf(thread)
  if (source.platform === 'app') return null
  const text = source.label === source.word ? source.word : `${source.word} · ${source.label}`
  const body = <>{source.platform === 'webhook' || source.platform === 'routine' ? <I icon={SOURCE_ICON[source.platform]} size={12} /> : <PlaceIcon platform={source.platform} size={12} />}<span className="truncate">{text}</span></>
  const chip = 'inline-flex h-[22px] min-w-0 shrink items-center gap-1 rounded-full bg-soft px-2 text-xs text-body no-underline'
  return thread.origin?.url ? <a href={thread.origin.url} target="_blank" rel="noreferrer" className={cn(chip, 'hover:bg-mid')}>{body}</a> : <span className={chip}>{body}</span>
}

export function ThreadAction({ thread }: { thread: ThreadWithMessages }) {
  const settle = useSettle('chat:' + thread.id)
  const issue = useSettlementProblems().find(item => item.thread.id === thread.id)
  const [pending, setPending] = useState(false)
  if (!settlementTarget(thread) || coderOf(thread.messages) || thread.readOnly) return null
  const working = running(thread, busyNow(thread.id))
  const blocked = !thread.archived && !issue?.unknown && (working || thread.waiting || thread.status === 'needs')
  const change = async () => {
    if (pending || blocked) return
    setPending(true)
    try {
      await settle({ threads: [thread], settled: issue?.unknown ? issue.settled : !thread.archived, retry: issue?.operation, checkOnly: !!issue?.unknown })
    } finally { setPending(false) }
  }
  const label = pending ? 'Saving…' : issue?.unknown ? 'Check status' : thread.archived ? 'Reopen' : 'Mark as done'
  const hint = blocked ? working ? 'Wait for the bot to finish first' : 'Answer the open question first'
    : pending ? label
    : issue?.unknown ? 'Check whether the change was saved'
    : thread.archived ? 'Show this thread in your lists again'
    : 'Hide this thread from your lists. A new reply brings it back.'
  const icon = pending ? Loading03Icon : issue?.unknown ? RefreshIcon : thread.archived ? Undo02Icon : CheckmarkCircle02Icon
  return <span className="ml-auto flex shrink-0 items-center gap-2 text-caption text-mute">
    {thread.archived && !issue?.unknown && <span className="flex items-center gap-1 phone:hidden"><I icon={CheckmarkCircle02Icon} className="text-pass" />Settled</span>}
    <Tooltip label={hint}>
      <Button variant="secondary" size="sm" aria-description={hint} aria-disabled={blocked || pending} aria-busy={pending} onClick={() => void change()}
        className={cn('rounded-full phone:px-2.5', blocked && 'cursor-default text-mute hover:bg-soft')}>
        <I icon={icon} className={cn(pending && 'motion-safe:animate-spin', !pending && !blocked && !thread.archived && !issue?.unknown && 'text-pass')} />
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

export function PanelButton({ bot, thread, panel }: { bot: Bot; thread?: ThreadWithMessages; panel: PanelToggle }) {
  const pose = useBotPose(bot)
  return <Tooltip label="Bot settings"><a href={botPath({ botId: bot.id, dialog: 'setup', detail: 'general' })} aria-label={`Open ${bot.name}’s settings`} className="absolute top-1.5 left-1/2 flex h-8 max-w-[50%] -translate-x-1/2 items-center gap-2 rounded-lg border-[0.5px] border-hair bg-card px-2.5 text-caption font-medium text-ink no-underline hover:bg-hover phone:hidden">
    {panel.title && thread ? <ThreadFaces ids={thread.members} size={24} /> : <Face bot={bot} state={pose} size={22} snug />}<span className="truncate">{panel.title ?? (thread && thread.id !== bot.id ? shownTitle(thread.title) : bot.name)}</span>
  </a></Tooltip>
}
