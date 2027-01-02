import { useContext, type ReactNode, type Ref } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { opensTo, type botActivity } from '@openhut/common/threads/activity.ts'
import { ListRow } from '@/components/rows'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { I } from '@/components/ui/icon'
import { shownTitle } from '@/features/threads/thread-row'
import { Face } from '@/components/bot-face'
import { botPath, threadRoute } from '@/config/paths'
import { useOwner, usePersonName } from '@/db/people'
import { Peek } from '@/features/threads/components/live'
import { Replying } from '@/features/threads/components/reply'
import { useKept } from '@/features/threads/use-lasting'
import { RunLogo } from '@/features/threads/components/run-line'
import { navigate } from '@/lib/router'
import type { ThreadWithMessages } from '@/db/threads'
import { PLATFORM_WORD, placeName, type SourcedThread } from '@/lib/places'
import { PlaceIcon } from '@/components/place-icon'
import { useBotPose } from '@/db/presence'
import { coderOf } from '@/features/threads/rows'

export function HeadIcon({ icon, label, active, badge, onClick, ref }: { ref?: Ref<HTMLButtonElement>; icon: IconSvgElement; label: string; active: boolean; badge?: ReactNode; onClick: () => void }) {
  return <Tooltip label={label}><Button size="icon" variant="ghost" ref={ref} aria-label={label} title={label} aria-pressed={active} onClick={onClick} className="phone:[&_svg]:size-5">
    <I icon={icon} size={15} />{badge}
  </Button></Tooltip>
}

export function ThreadHead({ thread }: { thread: ThreadWithMessages }) {
  const coder = coderOf(thread.messages)
  const title = shownTitle(thread.title)
  return <span className="flex min-w-0 items-center gap-2 py-1 text-sm font-medium text-ink">
    {coder && <RunLogo coder={coder} thread={thread} />}
    <span title={title} className="truncate leading-5 select-text">{title}</span>
  </span>
}

export function ContinueBar({ thread }: { thread: SourcedThread }) {
  const place = thread.place
  const where = place ? PLATFORM_WORD[place.platform] ?? place.platform : 'the other app'
  return <div className="shrink-0 px-8 pb-5 group-data-pane/drop:px-4 @max-md:px-4 phone:px-3 phone:pb-3">
    <div className="mx-auto flex max-w-[840px] items-center gap-2.5 rounded-xl bg-sidebar py-2.5 pr-2.5 pl-3.5 text-sm text-body phone:flex-wrap">
      {place && <PlaceIcon platform={place.platform} size={16} />}
      <span className="min-w-0 flex-1">This conversation continues in {place?.chat_name ? placeName(place) : where}</span>
      {thread.continueUrl && <Button variant="secondary" size="sm" href={thread.continueUrl} target="_blank" rel="noreferrer">Open in {where}<span className="text-xs text-mute">↗</span></Button>}
    </div>
  </div>
}

export function PanelButton({ bot }: { bot: Bot }) {
  const pose = useBotPose(bot)
  return <Tooltip label="Bot settings"><a href={botPath({ botId: bot.id, dialog: 'setup', detail: 'general' })} aria-label={`Open ${bot.name}’s settings`} className="absolute top-1.5 left-1/2 flex h-8 max-w-[50%] -translate-x-1/2 @max-md:static @max-md:translate-x-0 items-center gap-2 rounded-lg border-[0.5px] border-hair bg-card px-2.5 text-caption font-medium text-ink no-underline hover:bg-hover phone:hidden">
    <Face bot={bot} state={pose} size={22} snug /><span className="truncate">{bot.name}</span>
  </a></Tooltip>
}

type Activity = ReturnType<typeof botActivity>

const BETWEEN_MS = 1000

// Between the end of a job and the bot reading it nothing runs for a moment, so the label stays that long.
export function WorkingOn({ bot, work: now }: { bot: Bot; work: Omit<Activity, 'items'> & { items: (Activity['items'][number] & { ask?: string })[] } }) {
  const { show } = useContext(Replying)
  const me = useOwner()
  const nameOf = usePersonName()
  const work = useKept({ value: now.label ? now : undefined, ms: BETWEEN_MS })
  if (!work?.label) return null
  return <Peek title={work.label} trigger={<Button variant="quiet" size="xs" className="shrink-0 animate-fade phone:min-h-11">{work.label}</Button>}>{(close) => work.items.map(({ id, workers, title, detail, root, waiting, askedBy, ask }) => {
    const asked = askedBy && `Asked by ${askedBy === me ? 'you' : nameOf(askedBy)}`
    return <ListRow key={ask ?? id} onClick={() => {
      close()
      if (ask) {
        navigate(`${botPath({ botId: bot.id })}?ask=${ask}`, true)
        return requestAnimationFrame(() => show())
      }
      if (!waiting || !root || !show(root)) navigate(threadRoute({ botId: bot.id, threadId: opensTo({ id, workers }) }))
    }}>
      <span className="flex min-w-0 flex-1 flex-col py-1">
        <span className="truncate">{shownTitle(title)}</span>
        <span className="truncate text-xs text-mute">{[asked, detail !== work.label && detail].filter(Boolean).join(' · ')}</span>
      </span>
    </ListRow>
  })}</Peek>
}
