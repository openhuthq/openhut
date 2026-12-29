import { useContext } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AppStoreIcon } from '@hugeicons/core-free-icons'
import * as z from 'zod/mini'
import type { Ask } from '@openhut/common/asks/ask.ts'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { CardFoot, CardHead, ChatCard } from '@/components/chat-card'
import { CopyButton } from '@/components/copy-button'
import { ErrorNote } from '@/components/error-note'
import { Approve, RequestCard, useEntry } from '@/components/request-card'
import { AppIcon, LiveLink, ManageApp, OpenLive, toneOf, useAppCard } from '@/components/team-app-card'
import { Button } from '@/components/ui/button'
import { artifactPath } from '@/config/paths'
import { I } from '@/components/ui/icon'
import { Spinner } from '@/components/ui/spinner'
import { HoldAnswer, useAnswer } from '@/db/asks'
import { useTeamApps, type TeamApp } from '@/db/team-apps'
import { artifactQuery } from '@/features/artifacts/artifact-card'
import { Viewer } from '@/features/artifacts/artifact-pane'
import { mayAnswer, type AskIcon, type AskView } from '@/lib/asks'

const Draft = z.object({ appId: z.string(), ver: z.number(), artifactId: z.string() })

const PublishAsk: AskView = ({ bot, ask }) => {
  const input = z.safeParse(Draft, ask.input).data
  const app = useTeamApps().data?.apps.find((each) => each.id === input?.appId)
  if (!input) return <RequestCard bot={bot} change={ask} />
  if (!app) return <RequestCard bot={bot} change={ask}><div><Button size="sm" variant="secondary" href={artifactPath({ botId: bot.id, threadId: bot.id, artifactId: input.artifactId })}>Open draft</Button></div></RequestCard>
  if (ask.status === 'open' || (ask.status === 'done' && app.version === input.ver)) return <PublishCard bot={bot} ask={ask} app={app} ver={input.ver} />
  return <RequestCard bot={bot} change={ask} title={`${ask.title}, version ${input.ver}`} outcome={ask.status === 'expired' || (ask.status === 'done' && (app.live ?? 0) < input.ver) ? `Replaced by version ${app.version}` : undefined} />
}

const JUST_NOW_MS = 60_000
const justAnswered = ({ status, answeredAt }: Ask) => status === 'done' && (!answeredAt || Date.now() - Date.parse(answeredAt) < JUST_NOW_MS)

function PublishCard({ bot, ask, app, ver }: { bot: Bot; ask: Ask; app: TeamApp; ver: number }) {
  const { url, draft } = useAppCard(app)
  const answer = useAnswer(bot.id)
  const hold = useContext(HoldAnswer)
  const enters = useEntry(ask)
  const answering = (verb: 'approvals' | 'declines') => answer.mutate({ id: ask.id, verb, body: {}, said: verb === 'approvals' ? 'Publish' : 'Not now' })
  const publish = <Approve label="Publish" disabled={answer.isPending} onClick={() => answering('approvals')} />
  const open = <Button size="sm" variant="secondary" href={draft}>Open draft</Button>
  if (hold) return <RequestCard bot={bot} change={ask} actions={<>{publish}{open}</>}><Peek app={app} href={draft} /></RequestCard>
  const live = app.live === ver
  const failed = app.deployment === 'failed'
  const publishing = !live && !failed && (answer.isPending || app.deployment === 'domain' || justAnswered(ask))
  const mine = ask.status === 'open' && !failed && mayAnswer({ bot, ask })
  return <ChatCard data-ask className={enters ? 'animate-grow' : undefined}>
    <Peek app={app} href={draft} />
    <CardHead icon={<AppIcon app={app} className="size-8 rounded-lg text-sm" />} tone={toneOf(app, url)} title={app.title}
      status={statusOf({ app, ver, live, failed, publishing })} aside={!live && <LiveLink url={url} />} />
    <CardFoot>
      {live && url && <><OpenLive url={url} /><CopyButton text={url} label="Copy link" /><ManageApp app={app} variant="quiet" /></>}
      {publishing && <Button size="sm" disabled><Spinner />Publishing…</Button>}
      {!live && !publishing && (mine ? publish : <ManageApp app={app} variant="default" />)}
      {!live && open}
      {mine && !publishing && <Button size="sm" variant="quiet" onClick={() => answering('declines')}>Not now</Button>}
    </CardFoot>
    <ErrorNote message={answer.error?.message} />
  </ChatCard>
}

function statusOf({ app, ver, live, failed, publishing }: { app: TeamApp; ver: number; live: boolean; failed: boolean; publishing: boolean }) {
  if (live) return `Live · Version ${ver}`
  if (failed) return `Version ${ver} didn’t publish`
  if (publishing) return app.deployment === 'domain' ? 'Waiting for Cloudflare to set up the address' : `Version ${ver} is going live`
  return app.live ? `Version ${ver} is ready · People see version ${app.live}` : 'Ready to publish · Then choose who can open it'
}

function Peek({ app, href }: { app: TeamApp; href: string }) {
  const id = app.artifact ?? ''
  const view = useQuery({ ...artifactQuery(id), enabled: !!id }).data
  return <a href={href} aria-label={`Open the draft of ${app.title}`} className="relative block aspect-[16/9] w-full overflow-hidden border-b border-hair bg-soft">
    {view && <span inert className="pointer-events-none absolute top-0 left-0 block size-[200%] origin-top-left scale-50 animate-fade"><Viewer view={view} /></span>}
  </a>
}

const AppMark: AskIcon = () => <I icon={AppStoreIcon} size={18} />

export const icons = { publish_app: AppMark }
export const cards = { publish_app: PublishAsk }
