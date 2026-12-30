import { ConnectionSetup } from '@/features/connections/components/connection-page'
import { useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { PHONE } from '@/lib/media'
import { GOOGLE_KINDS, SIGN_IN_KINDS } from '@openhut/common/connections/connection.ts'
import type { Me } from '@openhut/common/team/team.ts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { openSignInTab, useAuthorizeConnection, useCreateConnection } from '@/features/connections/api/connections'
import { useConnections } from '@/db/connections'
import { uniqueName, type Integration } from '@/config/catalog'
import { Field } from '@/components/sheet'
import { GoogleClientGuide } from '@/components/google-client-guide'
import { useInstallSettings, useUpdateInstallSettings } from '@/db/install-settings'
import { useIsAdmin } from '@/db/people'
import { useGithubSetup } from '@/features/connections/components/github-app'
import { useAskForGithub, useGithubApp } from '@/features/connections/api/github-app'
import { connectStep } from '@/features/connections/github-setup'
import { CopyButton } from '@/components/copy-button'
import { Busy, Dot, Loading } from '@/components/status'
import { fieldError, formError } from '@/lib/api-client'
import { formValues, pasteToken, POSTGRES_URL } from '@/lib/form'
import { leave } from '@/lib/router'
import { cn } from '@/lib/utils'

const ROLE_SQL = `create role openhut_reader login password 'choose-a-password';
grant pg_read_all_data to openhut_reader;`
const CLICKHOUSE_SQL = `CREATE USER openhut_reader IDENTIFIED BY 'choose-a-password';
GRANT SELECT ON *.* TO openhut_reader;`

type FlowProps = { me: Me; item: Integration; close: () => void; returned: string | undefined }

export function ConnectSheet({ me, item, onClose }: { me: Me; item: Integration; onClose?: () => void }) {
  const returned = new URLSearchParams(location.search).get('error') ?? undefined
  const close = onClose ?? (() => leave('/connections'))
  const props = { me, item, returned, close }
  if (GOOGLE_KINDS.some((kind) => kind === item.name)) return <GoogleSheet {...props} />
  switch (item.name) {
    case 'postgres': return <PostgresSheet {...props} />
    case 'clickhouse': return <ClickHouseSheet {...props} />
    case 'betterstack': return <BetterStackSheet {...props} />
    case 'convex': return <ConvexSheet {...props} />
    case 'mcp': return <McpSheet {...props} />
    case 'github': return <GitHubSheet {...props} />
    default: return <QuickSheet {...props} />
  }
}

// These toggles replace the edited fields. Let the button take focus instead of
// letting the dialog keep focus on an input that is about to disappear.
function focusMode(event: MouseEvent) {
  if (matchMedia(PHONE).matches) event.stopPropagation()
}

function Mode({ on, children }: { on: boolean; children: ReactNode }) {
  return <fieldset disabled={!on} className={cn('col-start-1 row-start-1 m-0 flex min-w-0 flex-col gap-[inherit] border-0 p-0', !on && 'invisible')}>{children}</fieldset>
}

function sheetOf(item: Integration) {
  return { brand: item.name, title: `Connect ${item.title}`, blurb: item.short }
}

const FOOT = (close: () => void, busy: boolean, label: string) => <><Button data-cancel variant="secondary" onClick={close}>Cancel</Button>{busy ? <Busy label="Connecting…" /> : <Button type="submit">{label}</Button>}</>

function PostgresSheet({ item, close, returned }: FlowProps) {
  const create = useCreateConnection()
  const [mode, setMode] = useState('fields')
  const whole = useRef<HTMLInputElement>(null)
  const name = useNameField(item)
  function toWhole(host: HTMLInputElement): HTMLInputElement {
    flushSync(() => setMode('dsn'))
    whole.current?.focus()
    return whole.current ?? host
  }
  return <ConnectionSetup {...sheetOf(item)} onClose={close} error={formError(create.error, ['dsn', 'name']) ?? returned}
    onSubmit={(event) => {
      const field = formValues(event)
      const dsn = mode === 'dsn' ? field('dsn').trim() : `postgres://${encodeURIComponent(field('user').trim())}:${encodeURIComponent(field('password'))}@${field('host').trim()}:${field('port').trim() || '5432'}/${encodeURIComponent(field('database').trim())}`
      create.mutate({ kind: 'postgres', name: field('name').trim(), dsn })
    }}
    foot={FOOT(close, create.isPending, 'Test and connect')}>
    {name(fieldError(create.error, 'name'))}
    <span className="flex items-center gap-2 text-xs text-mute">Use a read-only role.<CopyButton text={ROLE_SQL} label="Copy SQL" /></span>
    <ToggleGroup onMouseDown={focusMode} variant="segmented" aria-label="How to enter it" className="w-fit phone:grid phone:w-full phone:grid-cols-2" value={mode} onPick={setMode}>
      <ToggleGroupItem value="fields">Address</ToggleGroupItem>
      <ToggleGroupItem value="dsn">Connection string</ToggleGroupItem>
    </ToggleGroup>
    <div className="grid gap-[inherit]">
      <Mode on={mode === 'dsn'}><Field label="Connection string" error={fieldError(create.error, 'dsn')}><Input ref={whole} mono name="dsn" required onPaste={pasteToken({ pattern: POSTGRES_URL })} placeholder="e.g. postgres://openhut_reader:…@host:5432/db" autoComplete="off" /></Field></Mode>
      <Mode on={mode === 'fields'}>
        <div className="grid grid-cols-[minmax(0,1fr)_88px] gap-2.5">
          <Field label="Host" error={fieldError(create.error, 'dsn')}><Input mono name="host" required onPaste={pasteToken({ pattern: POSTGRES_URL, into: toWhole })} placeholder="e.g. db.acme.internal" autoComplete="off" /></Field>
          <Field label="Port"><Input mono name="port" defaultValue="5432" inputMode="numeric" autoComplete="off" /></Field>
        </div>
        <Field label="Database"><Input mono name="database" required placeholder="e.g. billing" autoComplete="off" /></Field>
        <Field label="User"><Input mono name="user" required defaultValue="openhut_reader" autoComplete="off" /></Field>
        <Field label="Password"><Input mono name="password" type="password" required autoComplete="off" /></Field>
      </Mode>
    </div>
  </ConnectionSetup>
}

function ClickHouseSheet({ item, close, returned }: FlowProps) {
  const create = useCreateConnection()
  const [mode, setMode] = useState('fields')
  const name = useNameField(item)
  return <ConnectionSetup {...sheetOf(item)} onClose={close} error={formError(create.error, ['dsn', 'name']) ?? returned}
    onSubmit={(event) => {
      const field = formValues(event)
      create.mutate({ kind: 'clickhouse', name: field('name').trim(), dsn: mode === 'dsn' ? field('dsn').trim() : clickhouseDsn(field) })
    }}
    foot={FOOT(close, create.isPending, 'Test and connect')}>
    {name(fieldError(create.error, 'name'))}
    <span className="flex items-center gap-2 text-xs text-mute">Use a user that can only read.<CopyButton text={CLICKHOUSE_SQL} label="Copy SQL" /></span>
    <ToggleGroup onMouseDown={focusMode} variant="segmented" aria-label="How to enter it" className="w-fit phone:grid phone:w-full phone:grid-cols-2" value={mode} onPick={setMode}>
      <ToggleGroupItem value="fields">Address</ToggleGroupItem>
      <ToggleGroupItem value="dsn">Connection string</ToggleGroupItem>
    </ToggleGroup>
    <div className="grid gap-[inherit]">
      <Mode on={mode === 'dsn'}><Field label="Connection string" error={fieldError(create.error, 'dsn')}><Input mono name="dsn" required placeholder="e.g. https://openhut_reader:…@abc.clickhouse.cloud:8443/default" autoComplete="off" /></Field></Mode>
      <Mode on={mode === 'fields'}><div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2.5 phone:grid-cols-1">
        <div className="col-span-2 phone:col-span-1"><Field label="Address" error={fieldError(create.error, 'dsn')}><Input mono name="url" type="url" required placeholder="e.g. https://abc.clickhouse.cloud:8443" autoComplete="off" /></Field></div>
        <Field label="User"><Input mono name="user" required defaultValue="openhut_reader" autoComplete="off" /></Field>
        <Field label="Password"><Input mono name="password" type="password" autoComplete="off" /></Field>
        <Field label="Database"><Input mono name="database" placeholder="e.g. default" autoComplete="off" /></Field>
      </div></Mode>
    </div>
  </ConnectionSetup>
}

function clickhouseDsn(field: (name: string) => string): string {
  const url = new URL(field('url'))
  url.username = encodeURIComponent(field('user'))
  url.password = encodeURIComponent(field('password'))
  url.pathname = field('database') ? `/${encodeURIComponent(field('database'))}` : ''
  return url.toString().replace(/\/$/, '')
}

function BetterStackSheet({ item, close, returned }: FlowProps) {
  const create = useCreateConnection()
  const name = useNameField(item)
  return <ConnectionSetup {...sheetOf(item)} onClose={close} error={formError(create.error, ['token', 'name']) ?? returned}
    onSubmit={(event) => {
      const field = formValues(event)
      create.mutate({ kind: 'betterstack', name: field('name').trim(), token: field('token').trim() })
    }}
    foot={FOOT(close, create.isPending, 'Test and connect')}>
    {name(fieldError(create.error, 'name'))}
    <Field label="Telemetry API token" error={fieldError(create.error, 'token')}><Input mono name="token" type="password" required placeholder="Paste the token" autoComplete="off" /></Field>
    <span className="flex items-center gap-2 text-xs text-mute">From API tokens › Team-based tokens, the one marked Telemetry.<Button variant="secondary" size="sm" href="https://betterstack.com/settings/api-tokens/0" target="_blank" rel="noreferrer">Open Better Stack</Button></span>
  </ConnectionSetup>
}

function ConvexSheet({ item, close, returned }: FlowProps) {
  const create = useCreateConnection()
  const name = useNameField(item)
  return <ConnectionSetup {...sheetOf(item)} onClose={close} error={formError(create.error, ['deployKey', 'name']) ?? returned}
    onSubmit={(event) => {
      const field = formValues(event)
      create.mutate({ kind: 'convex', name: field('name').trim(), deployKey: field('deployKey').trim() })
    }}
    foot={FOOT(close, create.isPending, 'Test and connect')}>
    {name(fieldError(create.error, 'name'))}
    <Field label="Deploy key" error={fieldError(create.error, 'deployKey')}><Input mono name="deployKey" type="password" required placeholder="e.g. prod:happy-otter-123|eyJ…" autoComplete="off" /></Field>
    <span className="flex items-center gap-2 text-xs text-mute">From Settings › Deploy keys. Convex’s official MCP server runs on this computer with it.<Button variant="secondary" size="sm" href="https://dashboard.convex.dev" target="_blank" rel="noreferrer">Open Convex</Button></span>
  </ConnectionSetup>
}

function McpSheet({ item, close, returned }: FlowProps) {
  const create = useCreateConnection()
  const authorize = useAuthorizeConnection()
  const [auth, setAuth] = useState('header')
  const [noValue, setNoValue] = useState(false)
  const name = useNameField(item)
  const error = create.error ?? authorize.error
  return <ConnectionSetup {...sheetOf(item)} onClose={close} error={formError(error, ['url', 'header', 'name']) ?? returned}
    onSubmit={(event) => {
      const field = formValues(event)
      const server = { name: field('name').trim(), url: field('url') }
      if (auth === 'oauth') return authorize.mutate({ kind: 'mcp', ...server, tab: openSignInTab() })
      setNoValue(auth === 'header' && !field('headerValue').trim())
      if (auth === 'header' && !field('headerValue').trim()) return
      create.mutate({ kind: 'mcp', ...server, header: auth === 'header' ? `${field('headerName').trim()}: ${field('headerValue').trim()}` : undefined })
    }}
    foot={FOOT(close, create.isPending || authorize.isPending, 'Connect')}>
    {name(fieldError(error, 'name'))}
    <Field label="URL" error={fieldError(error, 'url')}><Input mono name="url" type="url" required placeholder="e.g. https://mcp.example.com/mcp" autoComplete="off" /></Field>
    <ToggleGroup onMouseDown={focusMode} variant="segmented" aria-label="How it signs in" className="w-fit phone:grid phone:w-full phone:grid-cols-3" value={auth} onPick={setAuth}>
      <ToggleGroupItem value="none">Public</ToggleGroupItem>
      <ToggleGroupItem value="header">Header</ToggleGroupItem>
      <ToggleGroupItem value="oauth">Sign in</ToggleGroupItem>
    </ToggleGroup>
    <Mode on={auth === 'header'}><div className="grid grid-cols-[170px_minmax(0,1fr)] gap-2.5 phone:grid-cols-1">
      <Field label="Header" error={fieldError(error, 'header')}><Input name="headerName" defaultValue="Authorization" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} /></Field>
      <Field label="Value" error={noValue ? 'Enter the value.' : undefined}><Input mono name="headerValue" type="password" placeholder="e.g. Bearer …" autoComplete="off" /></Field>
    </div></Mode>
  </ConnectionSetup>
}

function GoogleSheet(props: FlowProps) {
  const { item, close, returned } = props
  const admin = useIsAdmin()
  const settings = useInstallSettings(admin)
  const google = settings.data?.google
  const save = useUpdateInstallSettings()
  const quick = useQuickConnect()
  if (!admin || google?.set) return <QuickForm {...props} quick={quick} />
  if (!google) return <ConnectionSetup {...sheetOf(item)} onClose={close} error={settings.error?.message} foot={null}>{settings.isPending && <Loading />}</ConnectionSetup>
  return <ConnectionSetup {...sheetOf(item)} blurb="Google needs your own OAuth client first. An admin sets it up once and the whole team uses it." eta="5 minutes" onClose={close}
    error={formError(save.error, ['googleClientId', 'googleClientSecret']) ?? returned} safe="The secret stays on this server."
    onSubmit={(event) => {
      const field = formValues(event)
      const tab = openSignInTab()
      save.mutate({ googleClientId: field('clientId').trim(), googleClientSecret: field('clientSecret').trim() }, { onSuccess: () => quick.connect(item, tab), onError: () => tab?.close() })
    }}
    foot={FOOT(close, save.isPending || quick.pending, 'Save and connect')}>
    <GoogleClientGuide redirectUris={[google.connectionsRedirectUri, google.signInRedirectUri]} error={save.error} apis />
  </ConnectionSetup>
}

function GitHubSheet(props: FlowProps) {
  const { item, close } = props
  const admin = useIsAdmin()
  const github = useGithubApp()
  const info = github.data
  const askAdmin = useAskForGithub()
  const [ready, setReady] = useState(false)
  const setup = useGithubSetup({ onClose: close, onDone: () => setReady(true) })
  if (!info) return <ConnectionSetup {...sheetOf(item)} onClose={close} error={github.error?.message} foot={null}>{github.isPending && <Loading />}</ConnectionSetup>
  const step = connectStep({ admin, app: !!info.app, started: setup.started, ready })
  if (step === 'setup') return <ConnectionSetup {...sheetOf(item)} onClose={close} {...setup.sheet} />
  if (step === 'connect') return <QuickSheet {...props} />
  return <ConnectionSetup {...sheetOf(item)} blurb="An admin sets GitHub up once for your team." onClose={close} error={askAdmin.error && !info.asked ? 'Couldn’t ask an admin. Try again.' : undefined}
    foot={<><Button data-cancel variant="secondary" onClick={close}>Cancel</Button>
      {info.asked ? <span className="inline-flex h-8 items-center gap-1.5 px-1 phone:h-auto text-caption text-mute"><Dot tone="wait" className="animate-none" />Asked. Waiting for an admin to set up GitHub</span>
        : <Button disabled={askAdmin.isPending} onClick={() => askAdmin.mutate(undefined)}>Ask an admin</Button>}</>} />
}

function QuickSheet(props: FlowProps) {
  const quick = useQuickConnect()
  return <QuickForm {...props} quick={quick} />
}

function QuickForm({ item, close, returned, quick }: FlowProps & { quick: ReturnType<typeof useQuickConnect> }) {
  const again = quick.error || returned ? 'Try again' : 'Connect'
  return <ConnectionSetup {...sheetOf(item)} onClose={close} error={quick.error ?? returned}
    foot={<><Button data-cancel variant="secondary" onClick={close}>Cancel</Button>
      <Button disabled={quick.pending} onClick={() => quick.connect(item)}>{quick.pending ? 'Connecting…' : again}</Button></>} />
}

export function useQuickConnect() {
  const authorize = useAuthorizeConnection()
  const create = useCreateConnection()
  const taken = (useConnections().data ?? []).map((connection) => connection.name)
  const github = !!useGithubApp().data?.app
  const direct = (item: Integration) => (item.name === 'github' ? github : QUICK.has(item.name)) || GOOGLE_KINDS.some((kind) => kind === item.name)
  const connect = (item: Integration, opened?: Window | null) => {
    authorize.reset()
    create.reset()
    const name = uniqueName({ title: item.title, taken })
    if (item.name === 'excalidraw') return create.mutate({ kind: 'excalidraw', name })
    const tab = opened === undefined ? openSignInTab() : opened
    const kind = SIGN_IN_KINDS.find((each) => each === item.name)
    if (kind) authorize.mutate({ kind, name, tab })
  }
  const incomplete = authorize.isSuccess && !authorize.data?.connectionId
  const error = (authorize.error ?? create.error)?.message ?? (incomplete ? 'The sign-in didn’t finish. Try again.' : undefined)
  const failed = create.error ? 'excalidraw' : authorize.variables?.kind
  const waiting = create.isPending ? 'excalidraw' : authorize.isPending && authorize.variables?.kind
  const noteOf = (item: Integration) => {
    if (waiting === item.name) return <span role="status">{create.isPending ? 'Connecting…' : 'Finish signing in in the other tab. Close it to stop.'}</span>
    return error && failed === item.name ? <span role="alert" className="text-fail">{error}</span> : item.short
  }
  return { direct, connect, noteOf, pending: authorize.isPending || create.isPending, error }
}

const QUICK = new Set(['posthog', 'linear', 'composio', 'github', 'excalidraw'])

function useNameField(item: Integration) {
  const taken = (useConnections().data ?? []).map((connection) => connection.name)
  return (error: string | undefined) => <Field label="Name" error={error}><Input name="name" required defaultValue={uniqueName({ title: item.title, taken })} maxLength={60} autoComplete="off" /></Field>
}
