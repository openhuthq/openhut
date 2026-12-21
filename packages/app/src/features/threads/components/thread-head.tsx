import { useLayoutEffect, useRef, useState } from 'react'
import * as z from 'zod/mini'
import { Clock01Icon, WebhookIcon } from '@hugeicons/core-free-icons'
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
import { namesLine, useBotPose } from '@/db/presence'
import { coderOf, leadAsked } from '@/features/threads/rows'
import type { PanelToggle } from '@/features/threads/components/chat'

export function ThreadHead({ thread, phone }: { thread: ThreadWithMessages; phone: boolean }) {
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
  return <span className="absolute top-3 left-1/2 flex w-[min(560px,60%)] -translate-x-1/2 flex-col items-center gap-1 phone:static phone:max-w-full phone:w-auto phone:min-w-0 phone:translate-x-0">
    {phone && <Press ref={renameButton} title="Rename" onClick={() => setRenaming(true)} className="hidden h-11 max-w-full min-w-0 items-center gap-2 rounded-md px-2 text-base font-semibold text-ink hover:bg-hover phone:flex phone:justify-center">{faces(24)}<span className="truncate">{title}</span></Press>}
    <span className="contents phone:hidden">{faces(40)}</span>
    {renaming
      ? <RenameField title={thread.title} draft={rename.isError ? rename.variables : undefined} error={rename.isError ? 'Name wasn’t saved. Try again.' : undefined} onDone={done} className="h-8 max-w-[420px] text-center text-base font-semibold" />
      : !phone && <Press ref={renameButton} title="Rename" onClick={() => setRenaming(true)} className="h-8 max-w-full rounded-md px-2 text-base font-semibold text-ink hover:bg-hover phone:hidden"><span className="min-w-0 truncate">{title}</span></Press>}
    <span className="flex max-w-full min-w-0 items-center gap-1.5 text-caption text-mute phone:hidden">
      <span className="truncate">{[crew, starter && `started by ${starter}`].filter(Boolean).join(' · ')}</span>
      {!phone && <Reopen thread={thread} compact />}
      <SourceChip thread={thread} />
    </span>
  </span>
}

export const SOURCE_ICON = { webhook: WebhookIcon, routine: Clock01Icon }

export function SourceChip({ thread }: { thread: SourcedThread }) {
  const source = sourceOf(thread)
  if (source.platform === 'app') return null
  const text = source.label === source.word ? source.word : `${source.word} · ${source.label}`
  const body = <>{source.platform === 'webhook' || source.platform === 'routine' ? <I icon={SOURCE_ICON[source.platform]} size={12} /> : <PlaceIcon platform={source.platform} size={12} />}<span className="truncate">{text}</span></>
  const chip = 'inline-flex h-[22px] min-w-0 shrink items-center gap-1 rounded-full bg-soft px-2 text-xs text-body no-underline'
  return thread.origin?.url ? <a href={thread.origin.url} target="_blank" rel="noreferrer" className={cn(chip, 'hover:bg-mid')}>{body}</a> : <span className={chip}>{body}</span>
}

export function Reopen({ thread, compact }: { thread: ThreadWithMessages; compact?: boolean }) {
  const settle = useSettle('chat:' + thread.id)
  const issue = useSettlementProblems().find(item => item.thread.id === thread.id)
  const [pending, setPending] = useState(false)
  const state = pending ? 'pending' : issue?.unknown ? 'unknown' : issue && !issue.settled ? 'failed' : undefined
  const heading = useRef<HTMLElement | null>(null)
  // The button disappears before background list refreshes finish.
  useLayoutEffect(() => {
    if (thread.archived) return
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true })
    heading.current = null
  }, [thread.archived])
  const reopen = async (button: HTMLButtonElement) => {
    if (state === 'pending') return
    heading.current = button.closest('[data-thread-view]')?.querySelector<HTMLElement>('[data-thread-title]') ?? null
    setPending(true)
    try {
      const result = await settle({ threads: [thread], settled: issue?.unknown ? issue.settled : false, retry: issue?.operation, checkOnly: !!issue?.unknown })
      if (!result.confirmed.length) heading.current = null
    } finally { setPending(false) }
  }
  if (!thread.archived && !issue?.unknown) return null
  return <span className={cn('flex flex-wrap items-center gap-2 text-caption text-mute', !compact && 'mx-auto w-full max-w-[840px] px-4 py-1')}>
    <span>{issue?.unknown ? 'Status unknown' : 'Settled'}</span>
    <Button variant="link" aria-disabled={state === 'pending'} onClick={(event) => void reopen(event.currentTarget)} className="text-caption">{state === 'unknown' ? 'Check status' : 'Reopen'}</Button>
    <Feedback error={state === 'failed'} message="Couldn’t reopen this thread. Try again." />
    <Feedback error={state === 'unknown'} message="Couldn’t check the thread status. Check again." />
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
