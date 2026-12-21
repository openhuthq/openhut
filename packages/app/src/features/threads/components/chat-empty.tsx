import { useEffect, type ReactNode } from 'react'
import * as z from 'zod/mini'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { startFailedKey } from '@/lib/query-keys'
import { EGGHEAD } from '@openhut/common/bots/profiles.ts'
import { type Bot } from '@openhut/common/bots/bot.ts'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { I } from '@/components/ui/icon'
import { useProviders } from '@/db/models'
import { useIsAdmin } from '@/db/people'
import { botState } from '@/components/status-badge'
import { useUpdateBot } from '@/db/bots'
import { Face } from '@/components/bot-face'
import { botPath } from '@/config/paths'
import { Feedback } from '@/components/feedback'

export function ChatEmpty({ bot, suggest }: { bot: Bot; suggest?: (text: string) => void }) {
  const prompt = 'What can you do for me?'
  const state = botState(bot)
  const note = {
    running: '',
    starting: `${bot.name} is waking up. Usually under 30 seconds. You can type now.`,
    no_seat: `${bot.name} needs a model to answer.`,
    setup_failed: `${bot.name} couldn’t start. OpenHut keeps trying.`,
    not_answering: `${bot.name} isn’t answering. It restarts on its own.`,
    asleep: '',
  }[state]
  const detail = state === 'not_answering' || state === 'setup_failed' ? bot.healthDetail : ''
  return <Welcome bot={bot}>
    {suggest && bot.profile === EGGHEAD.profile && !note && <Button variant="secondary" round className="mt-2 self-start" onClick={() => suggest(prompt)}>{prompt}</Button>}
    {note && <p className="m-0 flex flex-wrap items-center gap-x-2 text-caption text-mute">{note}{state === 'no_seat' && <ModelStep bot={bot} />}</p>}
    {detail && <Details text={detail} />}
  </Welcome>
}

export function ModelStep({ bot }: { bot: Bot }) {
  const admin = useIsAdmin()
  const providers = useProviders({ enabled: bot.canEdit })
  const connected = providers.data?.some((provider) => provider.connected && provider.models.some((model) => model.on))
  const link = 'text-ink underline underline-offset-2'
  if (connected && bot.canEdit) return <a href={botPath({ botId: bot.id, dialog: 'setup', detail: 'general' })} className={link}>Choose a model for {bot.name}</a>
  if (!admin) return <span>Ask a team admin to connect one.</span>
  return <a href="/settings/models" className={link}>Connect a model</a>
}

export function Welcome({ bot, children }: { bot: Bot; children?: ReactNode }) {
  return <div className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-2.5"><span className="-mt-1"><Face bot={bot} size={28} /></span><div className="flex min-w-0 flex-col gap-2">
    <div className="msg-t text-base/[22px]">
      <p>Hey! I’m {bot.name}.</p>
      <p>{bot.profile === EGGHEAD.profile ? 'I can help you plan a project or find the right bot for a task.' : bot.summary || 'Ask me anything, or tell me what my job is.'}</p>
    </div>
    {children}
  </div></div>
}

export function Details({ text }: { text: string }) {
  return <Collapsible className="flex flex-col items-center gap-1.5 text-caption">
    <CollapsibleTrigger className="group/details inline-flex phone:min-h-11 pointer-coarse:min-h-11 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 py-0.5 text-mute hover:text-ink">Details<span className="[transition:transform_.15s] group-data-panel-open/details:rotate-90">›</span></CollapsibleTrigger>
    <CollapsibleContent><p className="m-0 max-w-[400px] rounded-lg bg-tint px-3 py-2 text-left font-mono text-xs [overflow-wrap:anywhere] text-body">{text}</p></CollapsibleContent>
  </Collapsible>
}

export function StartFailure({ bot }: { bot: Bot }) {
  const client = useQueryClient()
  const key = startFailedKey(bot.id)
  const failed = useQuery({ queryKey: key, queryFn: () => false, enabled: false })
  const start = useUpdateBot(bot.id)
  useEffect(() => {
    if (failed.data && bot.status === 'running') client.setQueryData(startFailedKey(bot.id), false)
  }, [failed.data, bot.status, bot.id, client])
  if (!failed.data || bot.status === 'running' || bot.applyError) return null
  return <div className="mx-auto flex max-w-[840px] items-center gap-2 px-4 py-1">
    <Feedback error message="Couldn’t confirm this bot started. Try again." />
    <Button size="sm" variant="secondary" disabled={start.isPending} onClick={() => start.mutate({ wanted: 'running' }, { onSuccess: () => client.setQueryData(key, false) })}>Start</Button>
  </div>
}
