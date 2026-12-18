import { PageHeader, DesktopNav } from '@/components/page-header'
import { ConnectionSetup, ConnectionPage, CONNECTION_BODY, CONNECTION_FOOT } from '@/features/connections/components/connection-page'
import { useContext, useState } from 'react'
import { Add01Icon, AlertCircleIcon, CheckmarkCircle02Icon, Key01Icon, LinkSquare02Icon } from '@hugeicons/core-free-icons'
import * as z from 'zod/mini'
import { AddSecret } from '@openhut/common/agents/secret.ts'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { ConnectionKind, SIGN_IN_KINDS, type Connection, type Permission, type ToolGroup } from '@openhut/common/connections/connection.ts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Glyph } from '@/components/glyph'
import { isBrand, type BrandName } from '@/components/brand-icons'
import { CARD_BUTTON, DialogCard, I, PILL } from '@/components/kit'
import { DialogTitle } from '@/components/ui/dialog'
import { Face } from '@/components/agent-face'
import { HoldAnswer, useAnswer, type Answer } from '@/lib/queries/asks'
import { askLine, toolAnswer, toolChoices, toolDetails, toolOutcome, undoable, type AskExtra, type AskIcon, type AskRow, type ToolChoice } from '@/lib/asks'
import { PHONE, useMedia } from '@/lib/media'
import { Details, RequestCard } from '@/components/request-card'
import { useGrants } from '@/lib/queries/grants'
import { openSignInTab, useAuthorizeConnection } from '@/features/connections/api/connections'
import { useConnections } from '@/lib/queries/connections'
import { connectionBrand, integration, titleOf } from '@/config/catalog'
import { GroupIcon, GROUPS, PermissionPicker } from '@/features/connections/components/permissions'
import { GitHubAskRow } from '@/features/connections/components/github-access'
import { Field } from '@/components/sheet'
import { formValues } from '@/lib/form'
import { PhoneConnectionRow } from '@/features/connections/components/connection-row'
import { openConnection, closeConnection } from '@/features/connections/connection-route'
import { useOpen } from '@/lib/router'
import { AppIcon } from '@/components/app-icon'
import { cn } from '@/lib/utils'

const State = z.catch(z.enum(['allow', 'ask']), 'ask')
const WantedApp = z.object({
  app: ConnectionKind,
  url: z.optional(z.string()),
  name: z.optional(z.string()),
  token: z.optional(z.string()),
  guide: z.optional(z.string()),
  link: z.optional(z.string()),
  permissions: z.optional(z.partialRecord(z.enum(['read', 'create', 'update', 'delete', 'other']), State)),
})
type Wanted = z.infer<typeof WantedApp>
const SHOWN: ToolGroup[] = ['read', 'create', 'update', 'delete']
const OPTION = 'flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-lg border-0 bg-transparent px-3 py-2 text-left'
const IDLE = 'shadow-[inset_0_0_0_1px_var(--hair)] hover:bg-hover'
const PICKED = 'bg-tint shadow-[inset_0_0_0_1.5px_var(--ink)]'
const ALL_ALLOWED: Record<ToolGroup, Permission> = { read: 'allow', create: 'allow', update: 'allow', delete: 'allow', other: 'allow' }
const SUGGESTED: Record<ToolGroup, Permission> = { read: 'allow', create: 'ask', update: 'ask', delete: 'ask', other: 'ask' }

const ConnectRow: AskRow = ({ agent, ask, compact }) => {
  const wanted = z.safeParse(WantedApp, ask.input).data
  const connections = useConnections().data ?? []
  const grants = useGrants({ agentId: agent.id }).data ?? []
  const phone = useMedia(PHONE)
  const opened = useOpen() === `connect:${ask.id}`
  const inbox = useContext(HoldAnswer)
  if (!wanted) return null
  const dialog = opened && ask.status === 'open' && <ConnectDialog agent={agent} ask={ask} wanted={wanted} onClose={closeConnection} />
  if (wanted.app === 'github') return <GitHubAskRow agent={agent} ask={ask} compact={compact} connect={dialog} />
  const done = ask.status === 'done'
  const granted = done ? connections.find((each) => grants.some((grant) => grant.connectionId === each.id) && matches({ connection: each, wanted })) : undefined
  const detail = granted ? granted.account.split(' · ')[0] || granted.name : detailOf(wanted)
  if (inbox) return <>
    <RequestCard agent={agent} change={ask} title={ask.title} actions={<Button type="button" size="sm" className={CARD_BUTTON} onClick={() => openConnection(ask.id)}>{wanted.token ? 'Add key' : `Connect ${nameOf(wanted)}`}</Button>} />
    {dialog}
  </>
  const scope = wanted.token ? hostOf(wanted.url) ?? wanted.token : detail
  const action = ask.status === 'open' && (agent.canEdit || ask.anyone
    ? <Button type="button" variant="secondary" className={PILL} onClick={() => openConnection(ask.id)}>{wanted.token ? 'Add key' : 'Connect'}</Button>
    : <span className="text-[13px] text-mute phone:col-span-full">Waiting for {agent.name}’s owner</span>)
  if (phone) return <>
    <PhoneConnectionRow ask={ask} compact={compact} brand={brandOf(wanted)} name={nameOf(wanted)} detail={granted?.account || scope} action={action} />
    {dialog}
  </>
  return <>
    <div className={cn('flex min-w-0 items-center', compact ? 'h-7 gap-2' : 'min-h-11 gap-3 rounded-lg px-2')} data-ask={ask.id}>
      <span className={cn('grid shrink-0 place-items-center', compact ? 'size-4' : 'size-6')}><Glyph name={brandOf(wanted)} size={compact ? 16 : 20} /></span>
      <span className={cn('flex min-w-0 flex-1 flex-col', compact ? 'text-[13px]' : 'text-sm')}>
        <span className="flex min-w-0 items-center gap-1 whitespace-nowrap"><span className="shrink-0 text-ink">{nameOf(wanted)}{typeof ask.input.agent === 'string' && <span className="text-mute"> for {ask.input.agent}</span>}</span>{(compact ? ask.description : detail) && <><span className="text-mute">·</span><span className="truncate text-mute">{compact ? askLine(ask) : detail}</span></>}</span>
        {!compact && <span className="truncate text-[13px] text-mute">{askLine(ask)}</span>}
      </span>
      {done && <span className={cn('inline-flex items-center gap-1.5 text-ink', compact ? 'text-[13px]' : 'h-7 text-[13px]')}><I icon={CheckmarkCircle02Icon} size={compact ? 14 : 16} className="animate-[pop_.45s_cubic-bezier(.2,.8,.2,1)] text-hue-green" />{!compact && 'Connected'}</span>}
      {ask.status === 'declined' && <span className="text-[13px] text-mute">Not now</span>}
      {ask.status === 'expired' && <span className="text-[13px] text-mute">Expired</span>}
      {action}
    </div>
    {dialog}
  </>
}

export const rows = { connect_app: ConnectRow }

const LABEL: Record<Exclude<ToolChoice, 'decline'>, string> = { always: 'Always allow', once: 'Allow once' }
const BUTTON = { once: 'default', always: 'secondary', decline: 'ghost' } as const

const ToolAsk: AskExtra = ({ agent, ask }) => {
  const phone = useMedia(PHONE)
  const answer = useAnswer(agent.id)
  const connection = useConnections().data?.find((each) => each.id === ask.input.connectionId)
  const brand = connection && connectionBrand(connection)
  const outcome = toolOutcome(ask)
  if (outcome) return <div className="flex max-w-[560px] min-w-0 items-center gap-2 py-1 text-[13px]" data-ask-answered>
    <AppIcon brand={brand} size={18} />
    <span className={cn('min-w-0 flex-1', ask.note ? '[overflow-wrap:anywhere]' : 'truncate')}><span className="text-ink">{ask.title}</span><span className="text-mute"> · {askLine(ask)}</span></span>
    <span className={cn('inline-flex shrink-0 items-center gap-1.5', ask.status === 'done' ? 'text-ink' : 'text-mute')}>{ask.status === 'done' && <I icon={CheckmarkCircle02Icon} size={14} className="animate-[pop_.45s_cubic-bezier(.2,.8,.2,1)] text-hue-green" />}{outcome}</span>
  </div>
  const lines = toolDetails(ask)
  const button = (choice: ToolChoice) => {
    const label = choice === 'decline' ? 'Deny' : LABEL[choice]
    return <Button key={choice} type="button" size="sm" variant={BUTTON[choice]} className={cn(CARD_BUTTON, choice === 'decline' && 'ml-auto text-body phone:ml-0 phone:border-hair', 'phone:w-full phone:min-w-0 phone:[overflow-wrap:anywhere]')}
      onClick={() => answer.mutate({ id: ask.id, ...toolAnswer(choice), ...choice !== 'decline' && { said: label } })} disabled={answer.isPending}>{label}</Button>
  }
  const action = ask.input.action
  const scope = action && typeof action === 'object' && 'label' in action && typeof action.label === 'string' ? action.label : lines[0]
  const actions = phone ? <div className="grid w-full min-w-0 grid-cols-2 gap-2.5">
    {button('once')}
    {button('decline')}
    <div className="col-span-2 flex min-w-0 flex-col gap-2 border-t border-hair pt-3">
      <span className="text-[13px] text-mute [overflow-wrap:anywhere]">Future requests from {agent.name} · {scope}</span>
      {button('always')}
    </div>
  </div> : toolChoices().map(button)
  return <RequestCard agent={agent} change={ask} error={answer.error?.message} title={ask.title} actions={actions} words={false}>
    {undoable(ask) && <span className="inline-flex items-center gap-1.5 text-[13px] text-ink"><I icon={AlertCircleIcon} size={14} className="text-hue-red" />This can’t be undone.</span>}
    <div className="phone:py-2.5"><Details>
      <span className="flex items-center gap-1.5 text-ink"><AppIcon brand={brand} size={18} />{lines[0]}</span>
      <span className="font-mono text-xs whitespace-pre-wrap">{lines.slice(1, 6).join('\n')}{lines.length > 6 && <span className="block text-mute-2">+{lines.length - 6} more lines</span>}</span>
    </Details></div>
  </RequestCard>
}

function useConnectionAnswer(agentId: string) {
  const answer = useAnswer(agentId, { now: true })
  const finish = async (choice: Answer) => {
    try {
      await answer.mutateAsync(choice)
    } catch {
      return
    }
    if (new URLSearchParams(location.search).get('open') === `connect:${choice.id}`) closeConnection()
  }
  return { answer, finish }
}

const KeyAsk: AskExtra = ({ agent, ask }) => {
  const opened = useOpen() === `connect:${ask.id}`
  const hold = useContext(HoldAnswer)
  const { answer, finish } = useConnectionAnswer(agent.id)
  const secret = z.safeParse(AddSecret, ask.input).data
  const submit = (value: string) => {
    const choice = { id: ask.id, verb: 'approvals', body: { answer: { value } } } as const
    if (!hold) return finish(choice)
    hold(choice)
    closeConnection()
  }
  return <>
    <RequestCard agent={agent} change={ask} title={ask.title} actions={<Button type="button" disabled={!secret} onClick={() => openConnection(ask.id)}>Add key</Button>} />
    {opened && secret && ask.status === 'open' && (agent.canEdit || ask.anyone) && <ConnectionSetup modal brand="mcp" icon={<I icon={Key01Icon} size={24} />} title="Add key" blurb={secret.name} onClose={closeConnection}
      error={answer.error?.message} onSubmit={(event) => submit(formValues(event)('value'))}
      foot={<Button type="submit" disabled={answer.isPending}>Save key</Button>}>
      <p className="m-0 text-sm text-body">{ask.description}</p>
      <dl className="m-0 grid gap-1 text-sm">
        <dt className="text-mute">Sent only to</dt>
        <dd className="m-0">{secret.hosts.join(', ')}</dd>
        <dt className="mt-2 text-mute">Header</dt>
        <dd className="m-0 font-mono text-[14px]">{secret.header}</dd>
      </dl>
      <Field label="Key"><Input name="value" type="password" autoComplete="off" maxLength={4000} required /></Field>
    </ConnectionSetup>}
  </>
}

export const cards = { call_tool: ToolAsk, add_secret: KeyAsk }

const ToolIcon: AskIcon = ({ ask }) => {
  const connection = useConnections().data?.find((each) => each.id === ask.input.connectionId)
  return <AppIcon brand={connection && connectionBrand(connection)} size={18} />
}

const ConnectIcon: AskIcon = ({ ask }) => {
  const wanted = z.safeParse(WantedApp, ask.input).data
  return <Glyph name={wanted ? brandOf(wanted) : 'mcp'} size={20} />
}

const KeyIcon: AskIcon = () => <I icon={Key01Icon} size={20} />

export const icons = { call_tool: ToolIcon, connect_app: ConnectIcon, add_secret: KeyIcon }

function ConnectDialog({ agent, ask, wanted, onClose }: { agent: Agent; ask: Ask; wanted: Wanted; onClose: () => void }) {
  const { answer, finish } = useConnectionAnswer(agent.id)
  const authorize = useAuthorizeConnection({ stay: true })
  const existing = (useConnections().data ?? []).filter((connection) => matches({ connection, wanted }))
  const [permissions, setPermissions] = useState<Record<ToolGroup, Permission>>(wanted.app === 'composio' ? ALL_ALLOWED : { ...SUGGESTED, ...wanted.permissions, read: 'allow' })
  const [choice, setChoice] = useState<string | null>()
  const chosen = choice === undefined ? existing[0]?.id : choice ?? undefined
  const name = nameOf(wanted)
  const brand = brandOf(wanted)
  const signIn = isSignIn(wanted)
  const approve = (body: object) => finish({ id: ask.id, verb: 'approvals', body: { answer: { ...body, permissions } } })
  const decline = () => finish({ id: ask.id, verb: 'declines', body: {} })
  const sheet = { modal: true, brand, title: `Connect ${name}`, blurb: `${agent.name} asked for this`, onClose }
  const connect = (fields: Record<string, string>) => {
    if (chosen) return approve({ connectionId: chosen })
    if (!signIn) return approve({ fields })
    authorize.mutate({ kind: wanted.app === 'mcp' ? 'mcp' : signInKind(wanted.app), name, url: wanted.url, askId: ask.id, permissions, tab: openSignInTab() }, { onSuccess: (done) => { if (done) onClose() } })
  }
  if (signIn) return <LinkCard reason={ask.description} agent={agent} name={name} brand={brand} app={wanted.app} waiting={authorize.isPending ? authorize.url ?? '' : undefined} error={answer.error?.message ?? authorize.error?.message} busy={answer.isPending}
    existing={existing} chosen={chosen} onChoose={setChoice}
    onConnect={() => connect({})} onCancel={() => authorize.reset()} onDecline={decline} onClose={onClose} />
  if (authorize.isPending) return <ConnectionSetup {...sheet} foot={<Button type="button" variant="secondary" onClick={() => { authorize.reset(); onClose() }}>Cancel</Button>}>
    <div className="flex flex-col items-center gap-2 py-8 text-center">
      <Spinner className="size-5" />
      <p className="m-0 mt-2 text-sm font-medium text-ink">Waiting for {name} sign-in…</p>
      <p className="m-0 text-[13px] text-mute">We opened it in a new tab. Come back here when you’re done.</p>
      {authorize.url && <p className="m-0 mt-3 text-[13px] text-mute">Didn’t open? <a href={authorize.url} target="_blank" rel="noreferrer" className="text-ink underline underline-offset-2">Open again</a></p>}
    </div>
  </ConnectionSetup>
  return <ConnectionSetup {...sheet} error={answer.error?.message ?? authorize.error?.message} safe={`${agent.name} gets access as soon as you connect.`}
    onSubmit={(event) => connect(fieldsOf({ wanted, field: formValues(event) }))}
    foot={<><Button type="button" data-cancel variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={answer.isPending}>Connect</Button></>}>
    <div className="flex flex-col gap-1.5">
      {existing.map((connection) => <Button key={connection.id} type="button" variant="bare" aria-pressed={chosen === connection.id} onClick={() => setChoice(connection.id)} className={cn(OPTION, chosen === connection.id ? PICKED : IDLE)}>
        <Glyph name={connectionBrand(connection)} size={20} />
        <span className="flex min-w-0 flex-1 flex-col"><span className="truncate text-[13px] text-ink phone:whitespace-normal phone:wrap-anywhere">Use existing: {connection.name}</span><span className="truncate text-xs text-mute phone:whitespace-normal phone:wrap-anywhere">{connection.account || `Connected by ${connection.ownerName}`} · {connection.agents === 1 ? '1 agent uses it' : `${connection.agents} agents use it`}</span></span>
        {chosen === connection.id && <I icon={CheckmarkCircle02Icon} size={16} className="text-ink" />}
      </Button>)}
      {signIn ? <Button type="button" variant="bare" aria-pressed={!chosen} onClick={() => setChoice(null)} className={cn(OPTION, chosen ? IDLE : PICKED)}>
        <span className="grid size-5 place-items-center text-ink"><I icon={Add01Icon} size={16} /></span>
        <span className="flex min-w-0 flex-1 flex-col"><span className="text-[13px] text-ink">{existing.length ? `Sign in to another ${name} account` : `Sign in to ${name}`}</span><span className="text-xs text-mute">Opens {name} in a new tab</span></span>
        <I icon={LinkSquare02Icon} size={14} className="text-mute" />
      </Button> : <>
        {existing.length > 0 && <Button type="button" variant="bare" aria-pressed={!chosen} onClick={() => setChoice(null)} className={cn(OPTION, chosen ? IDLE : PICKED)}>
          <span className="grid size-5 place-items-center text-ink"><I icon={Add01Icon} size={16} /></span>
          <span className="flex-1 text-[13px] text-ink">Connect a new one</span>
        </Button>}
        {!chosen && <KeyFields wanted={wanted} />}
      </>}
    </div>
    <div className="flex flex-col gap-1 phone:gap-3">
      <span className="text-xs text-mute">{agent.name} will be able to:</span>
      {SHOWN.map((group) => <div key={group} className="flex h-9 items-center gap-2.5 phone:grid phone:h-auto phone:grid-cols-[16px_minmax(0,1fr)] phone:gap-x-2 phone:gap-y-1 phone:[&>button]:col-span-full">
        <GroupIcon group={group} />
        <span className="flex-1 text-[13px] text-ink">{GROUPS[group].label}</span>
        <PermissionPicker value={permissions[group]} label={GROUPS[group].label} onPick={(permission) => setPermissions({ ...permissions, [group]: permission })} />
      </div>)}
    </div>
    <p className="m-0 text-[13px] text-mute">Not now? <Button type="button" variant="link" className="h-auto p-0 text-[13px] text-ink phone:min-h-11 phone:whitespace-normal" disabled={answer.isPending} onClick={decline}>Tell {agent.name} to do without it</Button></p>
  </ConnectionSetup>
}

function LinkCard({ reason, agent, name, brand, app, waiting, error, busy, existing, chosen, onChoose, onConnect, onCancel, onDecline, onClose }: {
  reason: string; agent: Agent; name: string; brand: BrandName; app: string; waiting?: string; error?: string; busy: boolean; existing: Connection[]; chosen?: string; onChoose: (id: string | null) => void
  onConnect: () => void; onCancel: () => void; onDecline: () => void; onClose: () => void
}) {
  const phone = useMedia(PHONE)
  const known = integration(app)
  const use = app === 'mcp' || !known ? '' : `: ${known.short}`
  const using = existing.find((connection) => connection.id === chosen)
  const idle = use ? use.slice(2) : `${agent.name} wants to use it`
  const line = waiting === undefined ? idle : 'Finish in the tab we opened.'
  const title = waiting === undefined ? `Connect ${name}` : `Signing in to ${name}…`
  const logos = <div className="flex items-center gap-3">
      <span className="grid size-16 place-items-center rounded-xl bg-soft shadow-[inset_0_0_0_0.5px_var(--hair)]"><Face agent={agent} size={44} snug /></span>
      <span aria-hidden className="flex items-center gap-1.5">{['', '[animation-delay:200ms]', '[animation-delay:400ms]'].map((delay) => <i key={delay} className={cn('size-1.5 rounded-full bg-mute-2', waiting !== undefined && 'animate-[blinkdot_1.2s_infinite]', delay)} />)}</span>
      <span className="grid size-16 place-items-center rounded-xl bg-soft shadow-[inset_0_0_0_0.5px_var(--hair)]"><Glyph name={brand} size={34} /></span>
    </div>
  const accounts = <>
    {waiting === undefined && existing.length > 0 && <div className="mt-6 flex w-full flex-col gap-1.5 text-left phone:mt-1 phone:gap-2">
      {phone && <span className="text-[14px] font-medium">Choose an account</span>}
      {existing.map((connection) => <Button key={connection.id} type="button" variant="bare" aria-pressed={chosen === connection.id} onClick={() => onChoose(connection.id)} className={cn(OPTION, chosen === connection.id ? PICKED : IDLE)}>
        <span className="flex min-w-0 flex-1 flex-col"><span className="truncate text-[13px] text-ink phone:text-[14px] phone:whitespace-normal phone:wrap-anywhere">{!phone && 'Use '}{connection.name}</span><span className="truncate text-xs text-mute phone:whitespace-normal phone:wrap-anywhere">{connection.account || `Connected by ${connection.ownerName}`}</span></span>
      </Button>)}
      <Button type="button" variant="bare" aria-pressed={!chosen} onClick={() => onChoose(null)} className={cn(OPTION, chosen ? IDLE : PICKED)}><span className="text-[13px] text-ink">Sign in to another account</span></Button>
    </div>}
    {error && <p role="alert" className="m-0 mt-4 w-full rounded-lg bg-[color-mix(in_oklch,var(--fail)_8%,transparent)] px-3 py-2 text-left text-[13px] text-ink">{error}</p>}
  </>
  const actions = <>
    {waiting === undefined
      ? <Button type="button" className="mt-14 h-10 w-full justify-center phone:mt-0 phone:min-h-12" disabled={busy} onClick={onConnect}>{using ? `Use ${using.name}` : `Connect ${name}`}</Button>
      : <Button type="button" variant="secondary" className="mt-14 h-10 w-full justify-center phone:mt-0 phone:min-h-12" disabled><Spinner />Waiting for {name}</Button>}
    {waiting === undefined
      ? <Button type="button" variant="bare" className="mt-4 h-9 text-sm text-mute hover:text-ink phone:mt-0 phone:flex phone:items-center" disabled={busy} onClick={onDecline}>{phone ? 'Decline request' : 'Not now'}</Button>
      : <span className="mt-4 flex h-9 items-center gap-3 text-sm text-mute">{waiting && <a href={waiting} target="_blank" rel="noreferrer" className="text-ink underline underline-offset-2">Open again</a>}<Button type="button" variant="bare" className="h-8 text-sm text-mute hover:text-ink" onClick={onCancel}>Cancel</Button></span>}
  </>
  if (phone) return <ConnectionPage modal title={title} onClose={onClose}>
    <div className={cn(CONNECTION_BODY, 'items-center text-center')}>
      {logos}
      <div className="grid gap-1">
        <span className="font-medium">{agent.name} asked for {name} access</span>
        <span className="text-[14px] text-mute">{waiting === undefined ? reason || line : line}</span>
      </div>
      {accounts}
    </div>
    <div className={CONNECTION_FOOT}>{actions}</div>
  </ConnectionPage>
  return <DialogCard onClose={onClose} className="w-[440px] items-center gap-0 px-10 pt-4 [&>header]:mb-4 pb-9 text-center">
    <PageHeader as={DialogTitle} trailing={<DesktopNav onClick={onClose} />} title={title} className="mb-0 w-full px-0 text-left" />
    {logos}
    <p className="m-0 mt-2 max-w-[300px] text-sm text-mute">{line}</p>
    {accounts}
    {actions}
  </DialogCard>
}

function KeyFields({ wanted }: { wanted: Wanted }) {
  const phone = useMedia(PHONE)
  if (wanted.app === 'postgres') return <Field label="Connection string"><Input mono name="dsn" type="password" required autoComplete="off" placeholder={phone ? 'postgres://reader:…@host/db' : 'e.g. postgres://reader:…@host:5432/db'} /></Field>
  if (wanted.app === 'clickhouse') return <Field label="Connection string"><Input mono name="dsn" type="password" required autoComplete="off" placeholder="e.g. https://reader:…@host:8443/default" /></Field>
  if (wanted.app === 'betterstack') return <Field label="Telemetry API token"><Input mono name="token" type="password" required autoComplete="off" placeholder="Paste the token" /></Field>
  if (wanted.app === 'convex') return <Field label="Deploy key"><Input mono name="deployKey" type="password" required autoComplete="off" /></Field>
  if (wanted.app !== 'mcp') return null
  return <div className="flex flex-col gap-2">
    {wanted.guide && <p className="m-0 text-[13px]/[19px] text-body">{wanted.guide}</p>}
    <Field label={wanted.token ?? 'Token'}><Input mono name="token" type="password" required autoComplete="off" placeholder={`Paste your ${wanted.token ?? 'token'}`} /></Field>
    {wanted.link && <a href={wanted.link} target="_blank" rel="noreferrer" className="w-fit text-[13px] text-ink underline underline-offset-2">Make one in {nameOf(wanted)} ↗</a>}
  </div>
}

function fieldsOf({ wanted, field }: { wanted: Wanted; field: (name: string) => string }): Record<string, string> {
  if (wanted.app === 'postgres') return { dsn: field('dsn') }
  if (wanted.app === 'clickhouse') return { dsn: field('dsn') }
  if (wanted.app === 'convex') return { deployKey: field('deployKey') }
  if (wanted.app === 'mcp' || wanted.app === 'betterstack') return { token: field('token') }
  return {}
}

function isSignIn(wanted: Wanted): boolean {
  if (wanted.app === 'mcp') return !wanted.token
  return SIGN_IN_KINDS.some((kind) => kind === wanted.app)
}

function signInKind(app: Wanted['app']) {
  return SIGN_IN_KINDS.find((kind) => kind === app)
}

function hostOf(url: string | undefined): string | undefined {
  return url && URL.canParse(url) ? new URL(url).host : undefined
}

function matches({ connection, wanted }: { connection: Connection; wanted: Wanted }): boolean {
  return connection.kind === wanted.app && (wanted.app !== 'mcp' || connection.account.split(' · ')[0] === hostOf(wanted.url))
}

function nameOf(wanted: Wanted): string {
  return wanted.name ?? titleOf(wanted.app)
}

function brandOf(wanted: Wanted): BrandName {
  const brand = connectionBrand({ kind: wanted.app, account: hostOf(wanted.url) ?? '', name: wanted.name })
  return isBrand(brand) ? brand : 'mcp'
}

function detailOf(wanted: Wanted): string {
  if (wanted.token) return 'token'
  if (wanted.app === 'clickhouse' || wanted.app === 'betterstack') return 'read only'
  if (wanted.app === 'postgres') return wanted.permissions?.create === 'allow' || wanted.permissions?.update === 'allow' ? '' : 'read only'
  return hostOf(wanted.url) ?? ''
}
