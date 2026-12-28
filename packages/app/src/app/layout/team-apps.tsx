import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { CloudflareSetup } from '@/features/connections'
import { Glyph } from '@/components/glyph'
import { Face } from '@/components/bot-face'
import { artifactPath } from '@/config/paths'
import { useBots } from '@/db/bots'
import { Button, Press } from '@/components/ui/button'
import { Dialog, DialogFoot, DialogHead } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useOwner } from '@/db/people'
import { request } from '@/lib/api-client'
import { navigate, useSearch } from '@/lib/router'

const app = {
  id: z.string(),
  bot: z.string(),
  title: z.string(),
  version: z.number(),
  live: z.nullable(z.number()),
}
const directory = z.object({
  base: z.nullable(z.string()),
  apps: z.array(z.object({ ...app, slug: z.string() })),
})
const review = z.object({
  ...app,
  artifact: z.string(),
  release: z.string(),
  host: z.nullable(z.string()),
  html: z.string(),
  viewers: z.array(z.string()),
  members: z.array(z.string()),
})
const result = z.object({ url: z.nullable(z.string()) })
const root = '/api/team-apps'
const link = (id = '') => '/work?open=team-apps' + (id ? '&id=' + encodeURIComponent(id) : '')

export function TeamApps({ onClose }: { onClose: () => void }) {
  const bots = useBots().data
  const query = new URLSearchParams(useSearch())
  const id = query.get('id') ?? ''
  const [setup, setSetup] = useState(false)
  const [returned, setReturned] = useState(false)
  const list = useQuery({
    queryKey: ['team-apps'],
    queryFn: () => request({ schema: directory, path: root + '/' }),
    retry: false,
    gcTime: 0,
  })
  const draft = useQuery({
    queryKey: ['team-app', id],
    enabled: !!id,
    retry: false,
    gcTime: 0,
    queryFn: () => request({ schema: review, path: root + '/' + encodeURIComponent(id) }),
  })
  const error = list.error ?? draft.error
  if (error || !list.data || (id && !draft.data))
    return (
      <Dialog size="confirm" onClose={onClose}>
        <DialogHead title="Team apps" subtitle={error?.message ?? 'Loading…'} onClose={onClose} />
        <DialogFoot>
          <Button onClick={onClose}>Close</Button>
        </DialogFoot>
      </Dialog>
    )
  if (setup || (!returned && (query.has('ticket') || query.has('canceled')))) {
    return (
      <CloudflareSetup
        id={id}
        ticket={query.get('ticket')}
        canceled={query.has('canceled')}
        onClose={onClose}
        onReady={async () => {
          await Promise.all([list.refetch(), id && draft.refetch()])
          setReturned(true)
          setSetup(false)
          navigate(link(id), true)
        }}
      />
    )
  }
  if (id && draft.data) return <Publish key={draft.data.release} data={draft.data} onClose={onClose} reconnect={() => setSetup(true)} />
  return (
    <Dialog size="narrow" onClose={onClose}>
      <DialogHead title="Team apps" onClose={onClose} subtitle={list.data.base ?? 'Connect Cloudflare to publish your first app.'} />
      <div className="grid gap-2 p-5">
        {!list.data.apps.length && (
          <p className="text-sm text-mute">Ask a bot to build a private app. Its draft will appear here for review.</p>
        )}
        {list.data.apps.map((item) => {
          const bot = bots?.find((b) => b.id === item.bot)
          return (
            <Press
              key={item.id}
              onClick={() => navigate(link(item.id))}
              className="flex items-center justify-between rounded-lg p-3 text-left hover:bg-soft"
            >
              <span className="flex min-w-0 items-center gap-3">
                {bot && <Face bot={bot} state="idle" size={28} still />}
                <span className="grid min-w-0">
                  <span className="truncate font-medium">{item.title}</span>
                  <span className="truncate text-caption text-mute">
                    {bot?.name ?? 'Bot unavailable'} · v{item.version}
                  </span>
                </span>
              </span>
              <span className="shrink-0 text-caption text-mute">{item.live === item.version ? 'Published' : 'Review draft'}</span>
            </Press>
          )
        })}
        <Press onClick={() => navigate('/settings/mcp')} className="flex items-center justify-between gap-3 rounded-lg p-3 text-left hover:bg-soft">
          <span className="grid">
            <span className="text-sm font-medium">Connect a coding agent</span>
            <span className="text-caption text-mute">T3 Code, Claude Code or Codex</span>
          </span>
          <span className="flex items-center gap-2">
            <Glyph name="t3code" size={28} />
            <Glyph name="claude" size={21} />
            <Glyph name="codex" size={21} />
          </span>
        </Press>
      </div>
      <DialogFoot>
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Button onClick={() => setSetup(true)}>{list.data.base ? 'Reconnect' : 'Connect Cloudflare'}</Button>
      </DialogFoot>
    </Dialog>
  )
}

function Publish({ data, onClose, reconnect }: { data: z.infer<typeof review>; onClose: () => void; reconnect: () => void }) {
  const bot = useBots().data?.find((b) => b.id === data.bot)
  const email = useOwner()
  const [picked, setPicked] = useState<string[]>()
  const viewers =
    picked ?? (data.viewers.length ? data.viewers.filter((v) => data.members.includes(v)) : data.members.filter((v) => v === email))
  const change = useMutation({
    mutationFn: (remove: boolean) =>
      request({
        schema: result,
        method: 'POST',
        path: root + '/' + data.id + (remove ? '/unpublish' : '/publish'),
        body: {
          release: data.release,
          host: data.host,
          ...(remove ? {} : { viewers }),
        },
      }),
  })
  if (change.data)
    return (
      <Dialog size="confirm" onClose={onClose}>
        <DialogHead title={change.data.url ? 'App published' : 'App offline'} subtitle={change.data.url ?? 'Your app data is retained.'} />
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Done
          </Button>
          {change.data.url && (
            <Button href={change.data.url} target="_blank" rel="noopener noreferrer">
              Open app
            </Button>
          )}
        </DialogFoot>
      </Dialog>
    )
  return (
    <Dialog size="narrow" onClose={onClose} className="flex flex-col overflow-hidden">
      <DialogHead title={'Publish ' + data.title} subtitle={data.host} onClose={onClose} />
      <div className="grid min-h-0 gap-3 overflow-y-auto p-5 text-sm">
        <div className="flex items-center gap-2">
          {bot && <Face bot={bot} state="idle" size={24} still />}
          <span className="min-w-0 flex-1 truncate">
            {bot?.name ?? 'Bot unavailable'} · Version {data.version}
          </span>
          {bot && (
            <Button
              variant="ghost"
              onClick={() =>
                navigate(
                  artifactPath({
                    botId: bot.id,
                    threadId: bot.id,
                    artifactId: data.artifact,
                  }),
                )
              }
            >
              Preview
            </Button>
          )}
        </div>
        <details>
          <summary className="cursor-pointer">Review HTML and scripts</summary>
          <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-soft p-3 text-xs">{data.html}</pre>
        </details>
        {!data.host ? (
          <p className="text-mute">Connect Cloudflare to choose viewers and publish. This draft stays private until you publish it.</p>
        ) : (
          <>
            <div className="font-medium">Who can open this app?</div>
            {!data.members.length && (
              <p className="text-caption text-mute">No verified teammates yet. Verify your OpenHut email before publishing.</p>
            )}
            {data.members.map((person) => (
              <label key={person} className="flex items-center gap-3">
                <Input
                  type="checkbox"
                  className="size-4"
                  checked={viewers.includes(person)}
                  onChange={(e) => setPicked(e.target.checked ? [...viewers, person] : viewers.filter((v) => v !== person))}
                />
                {person}
              </label>
            ))}
            <p className="text-caption text-mute">
              Cloudflare checks each email at sign-in. Viewers can see the entire HTML source. Saved data is separate for each person.
            </p>
          </>
        )}
        {data.live && (
          <Button variant="destructive-ghost" disabled={change.isPending} onClick={() => change.mutate(true)}>
            Unpublish
          </Button>
        )}
        {change.error && (
          <Button variant="ghost" onClick={reconnect}>
            Reconnect Cloudflare
          </Button>
        )}
      </div>
      <DialogFoot error={change.error?.message}>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        {!data.host ? (
          <Button onClick={reconnect}>Connect Cloudflare</Button>
        ) : (
          <Button disabled={!viewers.length || change.isPending} onClick={() => change.mutate(false)}>
            {change.isPending ? 'Updating…' : 'Publish'}
          </Button>
        )}
      </DialogFoot>
    </Dialog>
  )
}
