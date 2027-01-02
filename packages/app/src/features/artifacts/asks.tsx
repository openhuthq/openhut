import { useContext } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AppStoreIcon } from '@hugeicons/core-free-icons'
import * as z from 'zod/mini'
import type { Ask } from '@openhut/common/asks/ask.ts'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { draftAfterDecline } from '@openhut/common/team-app.ts'
import { CardBody, CardFoot, CardHead, ChatCard } from '@/components/chat-card'
import { CopyButton } from '@/components/copy-button'
import { ErrorNote } from '@/components/error-note'
import { Approve, RequestCard, useEntry } from '@/components/request-card'
import { AppIcon, LinkForAdmin, LiveLink, ManageApp, OpenLive, toneOf, useAppCard } from '@/components/team-app-card'
import { Button } from '@/components/ui/button'
import { artifactPath } from '@/config/paths'
import { I } from '@/components/ui/icon'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { HoldAnswer, useAnswer } from '@/db/asks'
import { useTeamApps, type TeamApp } from '@/db/team-apps'
import { artifactQuery } from '@/features/artifacts/artifact-card'
import { Viewer } from '@/features/artifacts/artifact-pane'
import { mayAnswer, type AskIcon, type AskView } from '@/lib/asks'
import { useEasedHeight } from '@/lib/motion'
import { cn } from '@/lib/utils'

const Draft = z.object({ appId: z.string(), ver: z.number(), artifactId: z.string() })

const PublishAsk: AskView = ({ bot, ask }) => {
  const input = z.safeParse(Draft, ask.input).data
  const apps = useTeamApps()
  const answer = useAnswer(bot.id)
  const hold = useContext(HoldAnswer)
  const app = apps.data?.apps.find((each) => each.id === input?.appId)
  const current = ask.status === 'open' || (ask.status === 'done' && app?.version === input?.ver)
  const box = useEasedHeight<HTMLDivElement>(`${current} ${!!answer.error}`)
  if (!input) return <RequestCard bot={bot} change={ask} no="Not now" />
  if (apps.isPending && !hold && ask.status === 'open') return <ChatCard aria-busy>
    <div className="aspect-[16/9] w-full border-b border-hair bg-soft" />
    <CardHead icon={<Skeleton className="size-8" />} title={ask.title} status={ask.description} />
    <CardFoot><Skeleton className="h-7 w-20" /></CardFoot>
  </ChatCard>
  if (!app) return <RequestCard bot={bot} change={ask} no="Not now" error={apps.isLoadingError ? 'Couldn’t load this app.' : undefined}
    actions={apps.isLoadingError && <Button size="sm" disabled={apps.isFetching} onClick={() => void apps.refetch()}>{apps.isFetching ? 'Trying…' : 'Try again'}</Button>}><div><Button size="sm" variant="secondary" href={artifactPath({ botId: bot.id, threadId: bot.id, artifactId: input.artifactId })}>Open draft</Button></div></RequestCard>
  const answering = (verb: 'approvals' | 'declines') => answer.mutate({ id: ask.id, verb, body: {}, said: verb === 'approvals' ? 'Publish' : 'Not now' })
  const fresh = !ask.answeredAt || (apps.dataUpdatedAt < Date.parse(ask.answeredAt) && Date.now() - Date.parse(ask.answeredAt) < JUST_NOW_MS)
  const busy = answer.isPending || (ask.status === 'done' && fresh)
  if (hold) return <RequestCard bot={bot} change={ask} no="Not now" actions={<><Approve label="Publish" onClick={() => answering('approvals')} /><OpenDraft app={app} /></>}>
    <Peek app={app} className="rounded-lg border" />
    <span className="text-caption text-mute">{readyLine({ app, ver: input.ver, mine: mayAnswer({ bot, ask }) })}</span>
  </RequestCard>
  const draft = draftAfterDecline(ask.status, input.ver, app)
  return <div ref={box} className="w-full max-w-[560px]">
    {current ? <PublishCard bot={bot} ask={ask} app={app} ver={input.ver} busy={busy} error={answer.error?.message} onAnswer={answering} />
      : <RequestCard bot={bot} change={ask} title={`${ask.title}, version ${input.ver}`} outcome={closedLine(ask)} after={draft && <OpenDraft app={app} label={draft} />} />}
  </div>
}

const JUST_NOW_MS = 60_000

function closedLine({ status, note }: Ask) {
  if (status === 'declined') return note ? `Not now: ${note}` : 'Not now'
  return status === 'expired' && note?.startsWith('A newer version') ? 'Replaced by a newer version' : undefined
}

function PublishCard({ bot, ask, app, ver, busy, error, onAnswer }: { bot: Bot; ask: Ask; app: TeamApp; ver: number; busy: boolean; error?: string; onAnswer: (verb: 'approvals' | 'declines') => void }) {
  const { url } = useAppCard(app)
  const enters = useEntry(ask)
  const live = app.live === ver
  const publishing = !live && (busy || app.deployment === 'domain')
  const failed = !live && !publishing && app.deployment === 'failed'
  const mine = ask.status === 'open' && !live && !publishing && mayAnswer({ bot, ask })
  return <ChatCard data-ask className={enters ? 'animate-grow' : undefined}>
    <Peek app={app} />
    <CardHead icon={<AppIcon app={app} className="size-8 rounded-lg text-sm" />} tone={toneOf(app, url)} title={app.title}
      status={statusOf({ app, ver, mine, live, failed, publishing })} aside={!live && <LiveLink url={url} />} />
    <CardFoot>
      {live && url && <><OpenLive url={url} /><CopyButton text={url} label="Copy link" /><ManageApp app={app} variant="quiet" /></>}
      {publishing && <Button size="sm" disabled><Spinner />Publishing…</Button>}
      {mine && !failed && <Approve label="Publish" onClick={() => onAnswer('approvals')} />}
      {!live && !publishing && (!mine || failed) && <><ManageApp app={app} variant="default" /><LinkForAdmin app={app} /></>}
      {!live && <OpenDraft app={app} />}
      {mine && <Button size="sm" variant="quiet" onClick={() => onAnswer('declines')}>Not now</Button>}
    </CardFoot>
    <CardBody><ErrorNote className="p-0" message={live || publishing ? undefined : error} /></CardBody>
  </ChatCard>
}

function OpenDraft({ app, label = 'Open draft' }: { app: TeamApp; label?: string }) {
  return <Button size="sm" variant="secondary" href={useAppCard(app).draft}>{label}</Button>
}

function readyLine({ app, ver, mine }: { app: TeamApp; ver: number; mine: boolean }) {
  if (app.live) return `Version ${ver} is ready · People see version ${app.live}`
  return `Version ${ver} is ready${mine ? ' · Only you can open it until you share it' : ''}`
}

function statusOf({ app, ver, mine, live, failed, publishing }: { app: TeamApp; ver: number; mine: boolean; live: boolean; failed: boolean; publishing: boolean }) {
  if (live) return `Live · Version ${ver}`
  if (failed) return `Version ${ver} didn’t publish`
  return publishing ? `Version ${ver} is going live. This can take a few minutes` : readyLine({ app, ver, mine })
}

function Peek({ app, className = 'border-b' }: { app: TeamApp; className?: string }) {
  const href = useAppCard(app).draft
  const id = app.artifact ?? ''
  const view = useQuery({ ...artifactQuery(id), enabled: !!id }).data
  return <a href={href} aria-label={`Open the draft of ${app.title}`} className={cn('relative block aspect-[16/9] w-full overflow-hidden border-hair bg-soft', className)}>
    {view && <span inert className="pointer-events-none absolute top-0 left-0 block size-[200%] origin-top-left scale-50 animate-fade"><Viewer view={view} /></span>}
  </a>
}

const AppMark: AskIcon = ({ ask }) => {
  const app = useTeamApps().data?.apps.find(({ id }) => id === ask.input.appId)
  const inbox = useContext(HoldAnswer)
  return app ? <AppIcon app={app} className={inbox ? 'size-4.5 rounded text-xs' : 'size-8 rounded-lg text-sm'} /> : <I icon={AppStoreIcon} size={18} />
}

export const icons = { publish_app: AppMark, unpublish_app: AppMark, delete_app: AppMark }
export const cards = { publish_app: PublishAsk }
