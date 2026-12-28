import { appState } from '@openhut/common/team-app.ts'
import { Face } from '@/components/bot-face'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/copy-button'
import { artifactPath } from '@/config/paths'
import { useBots } from '@/db/bots'
import { useIsAdmin } from '@/db/people'
import { useTeamApps, type TeamApp } from '@/db/team-apps'
import { usePath } from '@/lib/router'

export function TeamAppCard({ app, history, previewing = false }: { app: TeamApp; history?: string; previewing?: boolean }) {
  const bot = useBots().data?.find(b => b.id === app.bot)
  const admin = useIsAdmin()
  const { url, update, status } = appState(app, useTeamApps().data?.base)
  const path = usePath()
  const manage = path + '?open=team-apps&id=' + encodeURIComponent(app.id)
  const href = url ?? (app.artifact ? artifactPath({ botId: app.bot, threadId: app.bot, artifactId: app.artifact }) : manage)
  const target = url ? '_blank' : undefined
  return <div className="grid w-full min-w-0 max-w-[460px] gap-3 rounded-xl border border-hair bg-card p-3 text-left text-ink">
    <div className="flex items-center gap-2">
      <a href={href} target={target} rel="noopener noreferrer" className="flex min-w-0 flex-1 items-center gap-2.5 text-ink no-underline">
        {bot && <Face bot={bot} size={36} state="idle" still />}
        <span className="grid min-w-0 gap-0.5">
          <span className="truncate text-sm font-semibold">{app.title}</span>
          <span className="truncate text-caption text-mute">{url && <span aria-hidden className="mr-1.5 inline-block size-1.5 rounded-full bg-emerald-500" />}{status}{bot && ' · ' + bot.name}</span>
        </span>
      </a>
      {history && <Button href={history} variant="quiet" size="sm">History</Button>}
    </div>
    {url && <span className="text-caption text-mute">Sign in with your invited email.</span>}
    <div className="flex flex-wrap items-center gap-1.5">
      {(url || !previewing) && <Button size="sm" variant={url ? 'ink' : 'secondary'} href={href} target={target} rel="noopener noreferrer">{url ? 'Open app' : 'Try draft'}</Button>}
      {url && <CopyButton text={url} label="Copy link" />}
      {admin && <Button size="sm" variant={url ? 'ghost' : 'ink'} href={manage}>{update ? 'Review update' : url ? 'Access' : 'Publish'}</Button>}
    </div>
  </div>
}
