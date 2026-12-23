import { useEffect, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { startFailedKey } from '@/lib/query-keys'
import { STARTERS } from '@openhut/common/bots/first-bot.ts'
import { type Bot } from '@openhut/common/bots/bot.ts'
import { BulbIcon, Calendar03Icon, Mail01Icon } from '@hugeicons/core-free-icons'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useProviders } from '@/db/models'
import { useIsAdmin } from '@/db/people'
import { botState } from '@/components/status-badge'
import { useUpdateBot } from '@/db/bots'
import { Face } from '@/components/bot-face'
import { botPath } from '@/config/paths'
import { Feedback } from '@/components/feedback'

export function ChatEmpty({ bot, onStart }: { bot: Bot; onStart?: (text: string) => void }) {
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
    {note && <p className="m-0 flex flex-wrap items-center gap-x-2 text-caption text-mute">{note}{state === 'no_seat' && <ModelStep bot={bot} />}</p>}
    {detail && <Details text={detail} />}
    {onStart && !bot.summary && state !== 'no_seat' && <Starters onStart={onStart} />}
  </Welcome>
}

const LOOKS = [
  { icon: Calendar03Icon, color: 'text-hue-red' },
  { icon: Mail01Icon, color: 'text-hue-blue' },
  { icon: BulbIcon, color: 'text-hue-green' },
]

function Starters({ onStart }: { onStart: (text: string) => void }) {
  return <div className="flex flex-wrap gap-2 pt-1">
    {STARTERS.map((text, index) => <span key={text} data-moves className="animate-arrive" style={{ animationDelay: `${.2 + index * .07}s` }}>
      <Button variant="outline" onClick={() => onStart(text)}><Icon icon={LOOKS[index].icon} size={16} className={LOOKS[index].color} />{text}</Button>
    </span>)}
  </div>
}

function ModelStep({ bot }: { bot: Bot }) {
  const admin = useIsAdmin()
  const providers = useProviders({ enabled: bot.canEdit })
  const connected = providers.data?.some((provider) => provider.connected && provider.models.some((model) => model.on))
  const link = 'text-ink underline underline-offset-2'
  if (connected && bot.canEdit) return <a href={botPath({ botId: bot.id, dialog: 'setup', detail: 'general' })} className={link}>Choose a model for {bot.name}</a>
  if (!admin) return <span>Ask a team admin to connect one.</span>
  return <a href="/settings/models" className={link}>Connect a model</a>
}

export function Welcome({ bot, children }: { bot: Bot; children?: ReactNode }) {
  return <div className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-2.5"><span data-greeting className="-mt-1"><Face bot={bot} size={28} /></span><div className="flex min-w-0 flex-col gap-2">
    <div className="msg-t text-base/[22px]">
      <p>Hey! I’m {bot.name}.</p>
      <p>{bot.summary || 'Ask me anything, or tell me what my job is.'}</p>
    </div>
    {children}
  </div></div>
}

function Details({ text }: { text: string }) {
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
