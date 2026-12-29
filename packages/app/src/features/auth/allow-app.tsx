import { useEffect, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { McpAnswer, McpRequest, type McpScope } from '@openhut/common/team/mcp.ts'
import { ErrorNote } from '@/components/error-note'
import { Mark } from '@/components/mark'
import { McpAppIcon, McpScopes } from '@/components/mcp-app'
import { Button } from '@/components/ui/button'
import { useMe } from '@/db/people'
import { useSignOut } from '@/features/auth/api'
import { EntryScreen } from '@/features/auth/entry'
import { request, RequestError } from '@/lib/api-client'
import { pendingApp } from '@/lib/pending-app'
import { navigate } from '@/lib/router'

const LOCKED: McpScope[] = ['read']

export function AllowAppPage() {
  const query = location.search.slice(1)
  const asked = useQuery({ queryKey: ['mcp-request', query], retry: false, staleTime: Infinity, queryFn: () => request({ schema: McpRequest, path: `/api/mcp-requests?query=${encodeURIComponent(query)}` }) })
  const me = useMe()
  const signOut = useSignOut()
  const [unticked, setUnticked] = useState<McpScope[]>(['memory_read', 'memory_write', 'app_data'])
  const [stuck, setStuck] = useState(false)
  const answer = useMutation({
    mutationFn: (body: { accept: boolean; scopes: McpScope[] }) => request({ schema: McpAnswer, path: '/api/mcp-requests', method: 'POST', body: { query, ...body } }),
    onSuccess: ({ url }) => location.assign(url),
  })
  const error = asked.error ?? me.error ?? answer.error
  const signedOut = error instanceof RequestError && error.status === 401
  useEffect(() => {
    if (!signedOut) return
    if (pendingApp.save()) navigate('/login', true)
    else setStuck(true)
  }, [signedOut])
  const change = () => {
    history.replaceState(history.state, '', `${location.pathname}${location.search}`)
    pendingApp.save()
    signOut.mutate()
  }
  if (stuck) return <EntryScreen centered title="You can’t use this team" line="This account isn’t on the team the app asked for. Sign in with the one that is.">
    <Button size="entry" disabled={signOut.isPending} onClick={change}>Use another account</Button>
  </EntryScreen>
  if (signedOut) return null
  if (asked.error) return asked.error instanceof RequestError && asked.error.status < 500
    ? <EntryScreen centered title="This request didn’t work" line="This link is incomplete. Start again from your app." />
    : <EntryScreen centered title="OpenHut didn’t answer" line={asked.error.message}>
      <Button size="entry" disabled={asked.isFetching} onClick={() => void asked.refetch()}>Try again</Button>
    </EntryScreen>
  if (!me.data && me.error) return <EntryScreen centered title="OpenHut didn’t answer" line={me.error.message}>
    <Button size="entry" disabled={me.isFetching} onClick={() => void me.refetch()}>Try again</Button>
  </EntryScreen>
  if (!asked.data || !me.data) return null
  const { name, host, scopes } = asked.data
  const picked = scopes.filter((scope) => !unticked.includes(scope))
  if (answer.data) {
    const allowed = answer.variables.accept
    return <EntryScreen centered title={allowed ? `${name} is connected` : `${name} isn’t connected`} line={`Go back to ${name}. You can close this page.`} />
  }
  return <EntryScreen centered title={`Allow ${name} to use OpenHut?`}
    icon={<span aria-hidden className="mb-3 flex items-center gap-2.5"><McpAppIcon app={{ name, host }} size={48} /><span className="w-7 border-t-2 border-dotted border-mid" /><Mark className="size-12" /></span>}
    line={<>Signed in as <span className="text-ink">{me.data.user.email}</span>{me.data.teamName && ` at ${me.data.teamName}`} · <Button variant="quiet" size="text" className="inline" disabled={signOut.isPending} onClick={change}>Switch</Button></>}
    foot={<>You’ll go back to {host ? <span className="font-medium text-ink">{host}</span> : `${name} on this computer`}. Change this any time in Settings › MCP.</>}>
    <ErrorNote message={(answer.error ?? signOut.error)?.message} />
    <div role="group" aria-label={`${name} will be able to`} className="flex flex-col gap-2 rounded-xl border border-hair p-4">
      <span className="text-sm font-medium">{name} will be able to</span>
      <McpScopes offered={scopes} picked={[...LOCKED, ...picked]} disabled={answer.isPending} onPick={(next) => setUnticked(scopes.filter((scope) => !next.includes(scope)))} />
      <p className="m-0 border-t border-hair pt-3 text-caption text-mute">It can’t approve requests, delete bots or chats, or see your keys.</p>
    </div>
    <Button size="entry" disabled={answer.isPending} onClick={() => answer.mutate({ accept: true, scopes: picked })}>Allow</Button>
    <Button size="entry" variant="outline" disabled={answer.isPending} onClick={() => answer.mutate({ accept: false, scopes: [] })}>Cancel</Button>
  </EntryScreen>
}
