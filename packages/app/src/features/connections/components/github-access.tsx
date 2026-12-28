import { ConnectionSetup } from '@/features/connections/components/connection-page'
import { useState, type ReactNode } from 'react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { Button } from '@/components/ui/button'
import { AskFields, RequestCard } from '@/components/request-card'
import { Dot } from '@/components/status'
import { mayAnswer } from '@/lib/asks'
import { asks } from '@/db/asks'
import { useGithubSetup } from '@/features/connections/components/github-app'
import { useAskForGithub, useGithubApp, useWaiting } from '@/features/connections/api/github-app'
import { useCopy } from '@/components/copy-button'
import { ConnectionRow } from '@/features/connections/components/connection-row'
import { openConnection, closeConnection } from '@/features/connections/connection-route'
import { useOpen } from '@/lib/router'
import { useIsAdmin } from '@/db/people'
import { Feedback } from '@/components/feedback'

export function GitHubAskRow({ bot, ask, row, connect }: { bot: Bot; ask: Ask; row?: boolean; connect: ReactNode }) {
  const info = useGithubApp().data
  const askAdmin = useAskForGithub()
  const { copy, feedback } = useCopy('Copied. Send it to the GitHub account owner.')
  const admin = useIsAdmin()
  const opened = useOpen() === `connect:${ask.id}`
  const live = ask.status === 'open'
  const may = mayAnswer({ bot, ask })
  const waiting = useWaiting(ask.id, live && !!info?.app) > 0
  const [was, setWas] = useState(false)
  if (was !== waiting) {
    setWas(waiting)
    if (was) void asks.again()
  }
  const app = info?.app
  const status = live && info && statusOf({ app: app?.slug, asked: info.asked, waiting })
  const note = status && <span className="flex items-center gap-1.5 text-caption text-mute">{status.waits && <Dot tone="wait" />}{status.text}</span>
  const dialog = opened && live && info && (app ? connect : admin && <GitHubSetupDialog onClose={closeConnection} />)
  const main = { size: 'sm', variant: row ? 'secondary' : 'default' } as const
  const open = <Button {...main} onClick={() => openConnection(ask.id)}>Connect</Button>
  const setUp = admin ? open : !info?.asked && <Button {...main} disabled={askAdmin.isPending} onClick={() => askAdmin.mutate(undefined)}>Ask an admin</Button>
  const link = waiting && app?.installUrl
  const action = live && info && (!app ? setUp : link ? <Button {...main} onClick={() => void copy(link)}>Copy link</Button> : open)
  return <>
    {row ? <ConnectionRow bot={bot} ask={ask} brand="github" name="GitHub" detail={app?.owner} note={note} action={action} />
      : <RequestCard bot={bot} change={ask} actions={action}>
        <AskFields ask={ask} />
        {note}
        {!may && !app && action && <div>{action}</div>}
      </RequestCard>}
    <Feedback error={live && askAdmin.error && !app && !info?.asked} message="Couldn’t ask an admin to set up GitHub. Try again." />
    {live && waiting && feedback}
    {dialog}
  </>
}

function statusOf({ app, asked, waiting }: { app?: string; asked: boolean; waiting: boolean }): { text: string; waits?: boolean } | undefined {
  if (!app) return asked ? { text: 'Waiting for an admin to set up GitHub', waits: true } : { text: 'GitHub isn’t set up yet.' }
  return waiting ? { text: `Waiting for the owner to approve ${app}`, waits: true } : undefined
}

function GitHubSetupDialog({ onClose }: { onClose: () => void }) {
  const setup = useGithubSetup({ onClose })
  return <ConnectionSetup modal brand="github" onClose={onClose} {...setup.sheet} />
}
