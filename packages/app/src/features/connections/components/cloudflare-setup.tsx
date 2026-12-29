import { Fragment, useState } from 'react'
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { request, RequestError } from '@/lib/api-client'
import { Button, Press } from '@/components/ui/button'
import { MENU_TICK } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Step } from '@/components/window'
import { CloudflareToken } from './cloudflare-token'
import { ConnectionSetup } from './connection-page'

const offer = z.object({ design: z.boolean(), codes: z.boolean(), others: z.boolean() })
export const signInPage = queryOptions({
  queryKey: ['app-sign-in'],
  retry: false,
  queryFn: () => request({ schema: z.object({ ways: z.array(z.string()), offer: z.nullable(offer) }), path: '/api/team-apps/sign-in' }),
})
const zones = z.array(z.object({ id: z.string(), name: z.string(), account: z.string(), signIn: z.nullable(offer) }))
const LATER = 'later'
const unfinished = new Map([
  [LATER, 'Cloudflare isn’t answering right now. OpenHut keeps trying, and your sign-in page changes by itself.'],
  ['none', 'The sign-in page didn’t change.'],
  ['design', 'The sign-in page now shows your team, but email codes couldn’t be added.'],
  ['codes', 'Email codes are on, but your team name and logo couldn’t be added.'],
])

export function CloudflareSetup({
  id,
  base,
  tokenPage,
  ticket: returned,
  canceled,
  look,
  onClose,
  onReady,
}: {
  id: string
  base?: string | null
  tokenPage?: string
  ticket: string | null
  canceled: string | null
  look: boolean
  onClose: () => void
  onReady: () => void
}) {
  const [ticket, hold] = useState(returned)
  const [asking, ask] = useState(!base)
  const [picked, pick] = useState('')
  const [signIn, setSignIn] = useState(true)
  const [undone, setUndone] = useState(canceled)
  const left = unfinished.get(undone ?? '')
  const client = useQueryClient()
  const domain = base?.slice(base.indexOf('.') + 1)
  const git = useQuery({
    queryKey: ['app-git-access'],
    enabled: !!domain && !ticket && !look,
    retry: false,
    queryFn: () => request({ schema: z.object({ problem: z.optional(z.string()) }), path: '/api/team-apps/git' }),
  })
  const list = useQuery({
    queryKey: ['app-zones', ticket],
    enabled: !!ticket,
    retry: false,
    queryFn: () => request({ schema: zones, path: '/api/team-apps/zones', method: 'POST', body: { ticket } }),
  })
  const domains = base === undefined ? undefined : list.data?.filter((item) => !domain || item.name === domain)
  const zone = domains?.find((item) => item.id === picked) ?? domains?.[0]
  const adds = zone?.signIn
  const label = adds?.design ? 'Team name and logo' + (adds.codes ? ', and sign-in by email code' : ' on the sign-in page') : 'Sign-in by email code'
  const page = useQuery({ ...signInPage, enabled: look && !left }).data?.offer
  const checking = !domains && !list.error
  const opening = tokenPage ? 'Changing…' : 'Opening Cloudflare…'
  const again = tokenPage ? 'Use another token' : 'Sign in again'
  const none = domain ? `This account doesn’t have ${domain}. ${again} from the one that does.` : `This account has no active domain. ${again}, or add a domain in Cloudflare.`
  const count = domains?.length === 1 ? '1 domain found' : domains?.length + ' domains found'
  const found = zone ? count : none
  const status = domains ? found : 'Your domains didn’t load.'
  const connect = useMutation({
    networkMode: 'always',
    mutationFn: (zone: string | undefined) => request({
      schema: z.object({ url: z.optional(z.string()), left: z.nullish(z.string()) }),
      path: '/api/team-apps/' + (zone ? 'connect' : 'authorize'),
      method: 'POST',
      body: zone ? { ticket, zone, signIn: !!adds && signIn } : { id, signIn: look || !!left },
    }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['team-apps'] }),
  })
  const start = (zone?: string) => connect.mutate(zone, { onSuccess: ({ url, left }) => {
    if (url) window.location.assign(url)
    else if (left) setUndone(left)
    else onReady()
  } })
  const goTo = (text: string, variant?: 'ghost' | 'secondary') => (
    <Button variant={variant} disabled={connect.isPending || git.isFetching} focusableWhenDisabled onClick={() => tokenPage && !look && !left ? ask(true) : start()}>
      {connect.isPending && !connect.variables ? opening : text}
    </Button>
  )
  const cancel = <Button data-cancel variant="secondary" onClick={onClose}>Cancel</Button>
  const error = connect.error ?? list.error
  const sheet = {
    modal: true,
    brand: 'cloudflare' as const,
    onClose,
    safe: 'Bots never see your Cloudflare sign-in.',
    error: error && !(error instanceof RequestError) ? 'OpenHut didn’t answer. Check your connection and try again.' : error?.message,
  }
  if (tokenPage && asking && !look && !left) return <CloudflareToken page={tokenPage} domain={domain} onClose={onClose} onTicket={(next) => { hold(next); ask(false) }} />
  if (ticket && !left) return (
    <ConnectionSetup
      {...sheet}
      title={domain ? 'Reconnect Cloudflare' : 'Choose where apps will live'}
      blurb="Every app gets its own address on your domain."
      foot={zone || checking ? <Fragment key="connect">
        {goTo(again, 'ghost')}
        <Button disabled={connect.isPending || !zone} focusableWhenDisabled={connect.isPending} onClick={() => start(zone?.id)}>{connect.variables && connect.isPending ? 'Connecting…' : 'Connect domain'}</Button>
      </Fragment> : <Fragment key="again">{cancel}{goTo(again)}</Fragment>}
    >
      <div className="grid gap-2 text-sm">
        <p role="status" data-autofocus tabIndex={-1} className="m-0 text-body outline-none">{checking ? 'Checking your domains…' : status}</p>
        {checking && <><Skeleton className="h-16" />{!domain && <Skeleton className="h-16" />}</>}
        {zone && <div role="group" aria-label="Domain" className="grid max-h-64 gap-2 overflow-y-auto">
          {domains?.map((item) => (
            <Press
              key={item.id}
              aria-pressed={zone.id === item.id}
              onClick={() => pick(item.id)}
              className="flex items-center justify-between rounded-lg border border-hair p-3 text-left aria-pressed:bg-picked"
            >
              <span>
                {item.name}
                <span className="block text-caption text-body">{item.account}</span>
              </span>
              {zone.id === item.id && MENU_TICK}
            </Press>
          ))}
        </div>}
        {zone && !domain && (
          <p className="m-0 text-body">
            Apps get addresses like expenses.internal.{zone.name}. Nothing goes live until you publish.
          </p>
        )}
        {zone && adds && (
          <label className="mt-2 flex items-start gap-3 border-t border-hair pt-4 text-sm">
            <span className="min-w-0 flex-1">
              {label}
              <span className="mt-1 block text-caption text-mute">
                This applies to the whole {zone.account} account on Cloudflare, including {adds.others ? 'your other apps' : 'apps you later put'} behind Cloudflare Access.
              </span>
            </span>
            <Switch className="mt-0.5" checked={signIn} disabled={connect.isPending} aria-label={label} onCheckedChange={setSignIn} />
          </label>
        )}
      </div>
    </ConnectionSetup>
  )
  if (left) return (
    <ConnectionSetup
      {...sheet}
      title="Cloudflare is connected"
      blurb="You can publish apps now."
      foot={<>{undone !== LATER && goTo('Try again', 'ghost')}<Button onClick={onReady}>Continue</Button></>}
    >
      <p data-autofocus tabIndex={-1} className="m-0 text-sm text-body outline-none">{left}</p>
    </ConnectionSetup>
  )
  if (look && !canceled && page !== null) return (
    <ConnectionSetup {...sheet} title="Your sign-in page" blurb="What people see before an app opens." foot={<>{cancel}{goTo(tokenPage ? 'Change the page' : 'Continue to Cloudflare')}</>}>
      <div data-autofocus tabIndex={-1} className="grid gap-3 text-sm text-body outline-none">
        {page?.design !== false && <p className="m-0"><span className="font-medium text-ink">Your team’s name and logo</span> replace the code name Cloudflare shows there now.</p>}
        {page?.codes && <p className="m-0"><span className="font-medium text-ink">A code sent by email</span> gets people in, with no Cloudflare account.</p>}
        <p className="m-0 text-caption text-mute">This changes your whole Cloudflare account{page?.others ? ', including your other apps behind Cloudflare Access' : ''}.{!tokenPage && ' Cloudflare asks you to allow it.'}</p>
      </div>
    </ConnectionSetup>
  )
  const gitProblem = git.data?.problem ?? (git.isError ? 'OpenHut couldn’t check Git permissions with Cloudflare.' : undefined)
  const stopped = canceled && <p className="m-0">Sign-in canceled. Nothing changed.</p>
  if (domain) return (
    <ConnectionSetup
      {...sheet}
      title={id ? 'Reconnect Cloudflare' : 'Cloudflare is connected'}
      blurb="Every app gets its own address on your domain."
      foot={gitProblem ? <>
        {goTo('Hosting only', 'secondary')}
        <Button disabled={git.isFetching || connect.isPending} onClick={() => void git.refetch()}>{git.isFetching ? 'Checking…' : 'Check again'}</Button>
      </> : goTo('Reconnect', id ? undefined : 'secondary')}
    >
      <div data-autofocus tabIndex={-1} className="grid gap-3 text-sm text-body outline-none">
        {stopped}
        <span className="rounded-lg bg-soft px-3 py-2.5 font-medium text-ink wrap-anywhere">{domain}</span>
        {gitProblem ? <>
          <p role="status" className="m-0">{gitProblem}</p>
          <p className="m-0">You can still reconnect for hosting only. Your apps keep their addresses.</p>
        </> : <p className="m-0">To reconnect, {tokenPage ? 'create a new token in' : 'sign in to'} the Cloudflare account that has it. Your apps keep their addresses.</p>}
      </div>
    </ConnectionSetup>
  )
  return (
    <ConnectionSetup {...sheet} title="Connect Cloudflare" blurb="Once, for your whole team." foot={<>{cancel}{goTo('Continue to Cloudflare')}</>}>
      <div data-autofocus tabIndex={-1} className="grid gap-4 text-sm text-body outline-none">
        {stopped}
        <Step n={1} title="Sign in to Cloudflare">
          <span>Use the account that has your domain, with <a href="https://developers.cloudflare.com/cloudflare-one/setup/" target="_blank" rel="noreferrer" className="text-ink underline underline-offset-2">Zero Trust turned on</a>. OpenHut can then set up apps, their databases, code and sign-in rules, and read your domains.</span>
        </Step>
        <Step n={2} title="Choose your domain">
          Every app gets its own private address on it.
        </Step>
        <Step n={3} title="Choose who gets in">
          Only the teammates you pick can open an app. Cloudflare may charge for heavy use.
        </Step>
      </div>
    </ConnectionSetup>
  )
}
