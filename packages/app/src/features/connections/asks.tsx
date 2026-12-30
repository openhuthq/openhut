import { PageHeader, DesktopNav } from '@/components/ui/page-header'
import { ConnectionSetup, ConnectionPage, ConnectionBody, ConnectionFoot } from '@/features/connections/components/connection-page'
import { useContext, useState } from 'react'
import { Add01Icon, AlertCircleIcon, CheckmarkCircle02Icon, Key01Icon, LinkSquare02Icon } from '@hugeicons/core-free-icons'
import * as z from 'zod/mini'
import { AddSecret } from '@openhut/common/bots/secret.ts'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { askFields } from '@openhut/common/asks/words.ts'
import { ConnectionKind, SIGN_IN_KINDS, type Connection, type Permission, type ToolGroup } from '@openhut/common/connections/connection.ts'
import { Button } from '@/components/ui/button'
import { PickRow } from '@/components/rows'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Glyph } from '@/components/glyph'
import { isBrand, type BrandName } from '@/config/brand-icons'
import { I } from '@/components/ui/icon'
import { DialogCard } from '@/components/window'
import { DialogTitle } from '@/components/ui/dialog'
import { Face } from '@/components/bot-face'
import { HoldAnswer, useAnswer, type Answer } from '@/db/asks'
import { mayAnswer, toolAnswer, toolChoices, undoable, type AskIcon, type AskRow, type AskView } from '@/lib/asks'
import { PHONE, useMedia } from '@/lib/media'
import { AskFields, Details, RequestCard } from '@/components/request-card'
import { useConnections } from '@/db/connections'
import { openSignInTab, useAuthorizeConnection } from '@/features/connections/api/connections'
import { connectionBrand, integration, titleOf } from '@/config/catalog'
import { GroupIcon, GROUPS, PermissionPicker } from '@/features/connections/components/permissions'
import { GitHubAskRow } from '@/features/connections/components/github-access'
import { Field } from '@/components/sheet'
import { formValues, pasteToken, POSTGRES_URL } from '@/lib/form'
import { ConnectionRow } from '@/features/connections/components/connection-row'
import { openConnection, closeConnection } from '@/features/connections/connection-route'
import { useOpen } from '@/lib/router'
import { ConnectionIcon } from '@/features/connections/components/connection-icon'
import { cn } from '@/lib/utils'

const State = z.catch(z.enum(['allow', 'ask']), 'ask')
const WantedConnection = z.object({
  kind: ConnectionKind,
  url: z.optional(z.string()),
  name: z.optional(z.string()),
  token: z.optional(z.string()),
  guide: z.optional(z.string()),
  link: z.optional(z.string()),
  permissions: z.optional(z.partialRecord(z.enum(['read', 'create', 'update', 'delete', 'other']), State)),
})
type Wanted = z.infer<typeof WantedConnection>
const SHOWN: ToolGroup[] = ['read', 'create', 'update', 'delete']
const ALL_ALLOWED: Record<ToolGroup, Permission> = { read: 'allow', create: 'allow', update: 'allow', delete: 'allow', other: 'allow' }
const SUGGESTED: Record<ToolGroup, Permission> = { read: 'allow', create: 'ask', update: 'ask', delete: 'ask', other: 'ask' }

const ConnectRow: AskRow = ({ bot, ask, row }) => {
  const wanted = z.safeParse(WantedConnection, ask.input).data
  const opened = useOpen() === `connect:${ask.id}`
  if (!wanted) return null
  const dialog = opened && ask.status === 'open' && <ConnectDialog bot={bot} ask={ask} wanted={wanted} onClose={closeConnection} />
  if (wanted.kind === 'github') return <GitHubAskRow bot={bot} ask={ask} row={row} connect={dialog} />
  const connect = <Button size="sm" variant={row ? 'secondary' : 'default'} onClick={() => openConnection(ask.id)}>{wanted.token ? 'Add key' : 'Connect'}</Button>
  return <>
    {row ? <ConnectionRow bot={bot} ask={ask} brand={brandOf(wanted)} name={nameOf(wanted)} detail={detailOf(wanted)} action={connect} />
      : <RequestCard bot={bot} change={ask} actions={connect}><AskFields ask={ask} /></RequestCard>}
    {dialog}
  </>
}

export const rows = { add_connection: ConnectRow }

const LABEL = { once: 'Allow once', decline: 'Decline', always: 'Always allow' }
const BUTTON = { once: 'default', decline: 'secondary', always: 'quiet' } as const

const ToolAsk: AskView = ({ bot, ask }) => {
  const answer = useAnswer(bot.id)
  const actions = toolChoices().map((choice) => <Button size="sm" key={choice} variant={choice === 'once' && undoable(ask) ? 'destructive' : BUTTON[choice]} disabled={answer.isPending}
    onClick={() => answer.mutate({ id: ask.id, ...toolAnswer(choice), ...choice !== 'decline' && { said: LABEL[choice] } })}>{LABEL[choice]}</Button>)
  return <RequestCard bot={bot} change={ask} error={answer.error?.message} actions={actions} words={false}>
    {undoable(ask) && <span className="inline-flex items-center gap-1.5 text-caption text-ink"><I icon={AlertCircleIcon} size={14} className="text-fail" />This can’t be undone.</span>}
    {askFields(ask).length > 0 && <Details open={undoable(ask)}><AskFields ask={ask} /></Details>}
  </RequestCard>
}

function useConnectionAnswer(botId: string) {
  const answer = useAnswer(botId, { now: true })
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

const KeyAsk: AskView = ({ bot, ask }) => {
  const opened = useOpen() === `connect:${ask.id}`
  const hold = useContext(HoldAnswer)
  const { answer, finish } = useConnectionAnswer(bot.id)
  const ready = ask.kind === 'add_app_key' || z.safeParse(AddSecret, ask.input).success
  const submit = (value: string) => {
    const choice = { id: ask.id, verb: 'approvals', body: { answer: { value } }, said: 'Save key' } as const
    if (!hold) return finish(choice)
    hold(choice)
    closeConnection()
  }
  return <>
    <RequestCard bot={bot} change={ask} actions={<Button size="sm" disabled={!ready} onClick={() => openConnection(ask.id)}>Add key</Button>}><AskFields ask={ask} /></RequestCard>
    {opened && ready && ask.status === 'open' && mayAnswer({ bot, ask }) && <ConnectionSetup modal brand="mcp" icon={<I icon={Key01Icon} size={24} />} title="Add key" blurb={ask.description} onClose={closeConnection}
      error={answer.error?.message} onSubmit={(event) => submit(formValues(event)('value'))}
      foot={<Button type="submit" disabled={answer.isPending}>Save key</Button>}>
      <AskFields ask={ask} />
      <Field label="Key"><Input name="value" type="password" autoComplete="off" maxLength={4000} required /></Field>
    </ConnectionSetup>}
  </>
}

export const cards = { call_tool: ToolAsk, add_secret: KeyAsk, add_app_key: KeyAsk }

const ToolIcon: AskIcon = ({ ask }) => {
  const connection = useConnections().data?.find((each) => each.id === ask.input.connectionId)
  return <ConnectionIcon brand={connection && connectionBrand(connection)} size={18} />
}

const ConnectIcon: AskIcon = ({ ask }) => {
  const wanted = z.safeParse(WantedConnection, ask.input).data
  return <Glyph name={wanted ? brandOf(wanted) : 'mcp'} size={18} />
}

const KeyIcon: AskIcon = () => <I icon={Key01Icon} size={18} />

export const icons = { call_tool: ToolIcon, add_connection: ConnectIcon, add_secret: KeyIcon, add_app_key: KeyIcon }

function ConnectDialog({ bot, ask, wanted, onClose }: { bot: Bot; ask: Ask; wanted: Wanted; onClose: () => void }) {
  const { answer, finish } = useConnectionAnswer(bot.id)
  const authorize = useAuthorizeConnection({ stay: true })
  const existing = (useConnections().data ?? []).filter((connection) => matches({ connection, wanted }))
  const [permissions, setPermissions] = useState<Record<ToolGroup, Permission>>(wanted.kind === 'composio' ? ALL_ALLOWED : { ...SUGGESTED, ...wanted.permissions, read: 'allow' })
  const [choice, setChoice] = useState<string | null>()
  const chosen = choice === undefined ? existing[0]?.id : choice ?? undefined
  const name = nameOf(wanted)
  const brand = brandOf(wanted)
  const signIn = isSignIn(wanted)
  const approve = (body: object) => finish({ id: ask.id, verb: 'approvals', body: { answer: { ...body, permissions } } })
  const decline = () => finish({ id: ask.id, verb: 'declines', body: {} })
  const sheet = { modal: true, brand, title: `Connect ${name}`, blurb: `${bot.name} asked for this`, onClose }
  const connect = (fields: Record<string, string>) => {
    if (chosen) return approve({ connectionId: chosen })
    if (!signIn) return approve({ fields })
    authorize.mutate({ kind: wanted.kind === 'mcp' ? 'mcp' : signInKind(wanted.kind), name, url: wanted.url, askId: ask.id, permissions, tab: openSignInTab() }, { onSuccess: (done) => { if (done) onClose() } })
  }
  if (signIn) return <LinkCard reason={ask.description} bot={bot} name={name} brand={brand} kind={wanted.kind} waiting={authorize.isPending ? authorize.url ?? '' : undefined} error={answer.error?.message ?? authorize.error?.message} busy={answer.isPending}
    existing={existing} chosen={chosen} onChoose={setChoice}
    onConnect={() => connect({})} onCancel={() => authorize.reset()} onDecline={decline} onClose={onClose} />
  if (authorize.isPending) return <ConnectionSetup {...sheet} foot={<Button variant="secondary" onClick={() => { authorize.reset(); onClose() }}>Cancel</Button>}>
    <div className="flex flex-col items-center gap-2 py-8 text-center">
      <Spinner className="size-5" />
      <p className="m-0 mt-2 text-sm font-medium text-ink">Waiting for {name} sign-in…</p>
      <p className="m-0 text-caption text-mute">We opened it in a new tab. Come back here when you’re done.</p>
      {authorize.url && <p className="m-0 mt-3 text-caption text-mute">Didn’t open? <a href={authorize.url} target="_blank" rel="noreferrer" className="text-ink underline underline-offset-2">Open again</a></p>}
    </div>
  </ConnectionSetup>
  return <ConnectionSetup {...sheet} error={answer.error?.message ?? authorize.error?.message} safe={`${bot.name} gets access as soon as you connect.`}
    onSubmit={(event) => connect(fieldsOf({ wanted, field: formValues(event) }))}
    foot={<><Button data-cancel variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={answer.isPending}>Connect</Button></>}>
    <div className="flex flex-col gap-1.5">
      {existing.map((connection) => <PickRow key={connection.id} picked={chosen === connection.id} onClick={() => setChoice(connection.id)}>
        <Glyph name={connectionBrand(connection)} size={20} />
        <span className="flex min-w-0 flex-1 flex-col"><span className="truncate text-caption text-ink phone:whitespace-normal phone:wrap-anywhere">Use existing: {connection.name}</span><span className="truncate text-xs text-mute phone:whitespace-normal phone:wrap-anywhere">{connection.account || `Connected by ${connection.ownerName}`} · {connection.agents === 1 ? '1 bot uses it' : `${connection.agents} bots use it`}</span></span>
        {chosen === connection.id && <I icon={CheckmarkCircle02Icon} size={16} className="text-ink" />}
      </PickRow>)}
      {signIn ? <PickRow picked={!chosen} onClick={() => setChoice(null)}>
        <span className="grid size-5 place-items-center text-ink"><I icon={Add01Icon} size={16} /></span>
        <span className="flex min-w-0 flex-1 flex-col"><span className="text-caption text-ink">{existing.length ? `Sign in to another ${name} account` : `Sign in to ${name}`}</span><span className="text-xs text-mute">Opens {name} in a new tab</span></span>
        <I icon={LinkSquare02Icon} size={14} className="text-mute" />
      </PickRow> : <>
        {existing.length > 0 && <PickRow picked={!chosen} onClick={() => setChoice(null)}>
          <span className="grid size-5 place-items-center text-ink"><I icon={Add01Icon} size={16} /></span>
          <span className="flex-1 text-caption text-ink">Connect a new one</span>
        </PickRow>}
        {!chosen && <KeyFields wanted={wanted} />}
      </>}
    </div>
    <div className="flex flex-col gap-1 phone:gap-3">
      <span className="text-xs text-mute">{bot.name} will be able to:</span>
      {SHOWN.map((group) => <div key={group} className="flex h-9 items-center gap-2.5 phone:grid phone:h-auto phone:grid-cols-[16px_minmax(0,1fr)] phone:gap-x-2 phone:gap-y-1 phone:[&>button]:col-span-full">
        <GroupIcon group={group} />
        <span className="flex-1 text-caption text-ink">{GROUPS[group].label}</span>
        <PermissionPicker value={permissions[group]} label={GROUPS[group].label} onPick={(permission) => setPermissions({ ...permissions, [group]: permission })} />
      </div>)}
    </div>
    <Button size="sm" variant="quiet" className="-ml-2.5 self-start phone:-ml-3" disabled={answer.isPending} onClick={decline}>Decline</Button>
  </ConnectionSetup>
}

function LinkCard({ reason, bot, name, brand, kind, waiting, error, busy, existing, chosen, onChoose, onConnect, onCancel, onDecline, onClose }: {
  reason: string; bot: Bot; name: string; brand: BrandName; kind: string; waiting?: string; error?: string; busy: boolean; existing: Connection[]; chosen?: string; onChoose: (id: string | null) => void
  onConnect: () => void; onCancel: () => void; onDecline: () => void; onClose: () => void
}) {
  const phone = useMedia(PHONE)
  const known = integration(kind)
  const use = kind === 'mcp' || !known ? '' : `: ${known.short}`
  const using = existing.find((connection) => connection.id === chosen)
  const idle = use ? use.slice(2) : `${bot.name} wants to use it`
  const line = waiting === undefined ? idle : 'Finish in the tab we opened.'
  const title = waiting === undefined ? `Connect ${name}` : `Signing in to ${name}…`
  const logos = <div className="flex items-center gap-3">
      <span className="grid size-16 place-items-center rounded-xl bg-soft shadow-[inset_0_0_0_0.5px_var(--hair)]"><Face bot={bot} size={44} snug /></span>
      <span aria-hidden className="flex items-center gap-1.5">{['', '[animation-delay:200ms]', '[animation-delay:400ms]'].map((delay) => <i key={delay} className={cn('size-1.5 rounded-full bg-mute-2', waiting !== undefined && 'animate-blink', delay)} />)}</span>
      <span className="grid size-16 place-items-center rounded-xl bg-soft shadow-[inset_0_0_0_0.5px_var(--hair)]"><Glyph name={brand} size={34} /></span>
    </div>
  const accounts = <>
    {waiting === undefined && existing.length > 0 && <div className="mt-6 flex w-full flex-col gap-1.5 text-left phone:mt-1 phone:gap-2">
      {phone && <span className="text-[14px] font-medium">Choose an account</span>}
      {existing.map((connection) => <PickRow key={connection.id} picked={chosen === connection.id} onClick={() => onChoose(connection.id)}>
        <span className="flex min-w-0 flex-1 flex-col"><span className="truncate text-caption text-ink phone:text-[14px] phone:whitespace-normal phone:wrap-anywhere">{connection.name}</span><span className="truncate text-xs text-mute phone:whitespace-normal phone:wrap-anywhere">{connection.account || `Connected by ${connection.ownerName}`}</span></span>
      </PickRow>)}
      <PickRow picked={!chosen} onClick={() => onChoose(null)}><span className="text-caption text-ink">Sign in to another account</span></PickRow>
    </div>}
    {error && <p role="alert" className="m-0 mt-4 w-full rounded-lg bg-[color-mix(in_oklch,var(--fail)_8%,transparent)] px-3 py-2 text-left text-caption text-ink">{error}</p>}
  </>
  const actions = <>
    {waiting === undefined
      ? <Button size="block" className="mt-8 phone:mt-0" disabled={busy} onClick={onConnect}>{using ? `Use ${using.name}` : `Connect ${name}`}</Button>
      : <Button variant="secondary" size="block" className="mt-8 phone:mt-0" disabled><Spinner />Waiting for {name}</Button>}
    {waiting === undefined
      ? <Button variant="quiet" className="mt-2 phone:mt-0 phone:min-h-11" disabled={busy} onClick={onDecline}>Decline</Button>
      : <span className="mt-2 flex h-9 items-center gap-3 text-sm text-mute">{waiting && <a href={waiting} target="_blank" rel="noreferrer" className="text-ink underline underline-offset-2">Open again</a>}<Button variant="quiet" onClick={onCancel}>Cancel</Button></span>}
  </>
  if (phone) return <ConnectionPage modal title={title} onClose={onClose}>
    <ConnectionBody className="items-center text-center">
      {logos}
      <div className="grid gap-1">
        <span className="font-medium">{bot.name} asked for {name} access</span>
        <span className="text-[14px] text-mute">{waiting === undefined ? reason || line : line}</span>
      </div>
      {accounts}
    </ConnectionBody>
    <ConnectionFoot>{actions}</ConnectionFoot>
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
  if (wanted.kind === 'postgres') return <Field label="Connection string"><Input mono name="dsn" type="password" required autoComplete="off" onPaste={pasteToken({ pattern: POSTGRES_URL })} placeholder={phone ? 'postgres://reader:…@host/db' : 'e.g. postgres://reader:…@host:5432/db'} /></Field>
  if (wanted.kind === 'clickhouse') return <Field label="Connection string"><Input mono name="dsn" type="password" required autoComplete="off" placeholder="e.g. https://reader:…@host:8443/default" /></Field>
  if (wanted.kind === 'betterstack') return <Field label="Telemetry API token"><Input mono name="token" type="password" required autoComplete="off" placeholder="Paste the token" /></Field>
  if (wanted.kind === 'convex') return <Field label="Deploy key"><Input mono name="deployKey" type="password" required autoComplete="off" /></Field>
  if (wanted.kind !== 'mcp') return null
  return <div className="flex flex-col gap-2">
    {wanted.guide && <p className="m-0 text-caption/[19px] text-body">{wanted.guide}</p>}
    <Field label={wanted.token ?? 'Token'}><Input mono name="token" type="password" required autoComplete="off" placeholder={`Paste your ${wanted.token ?? 'token'}`} /></Field>
    {wanted.link && <a href={wanted.link} target="_blank" rel="noreferrer" className="w-fit text-caption text-ink underline underline-offset-2">Make one in {nameOf(wanted)} ↗</a>}
  </div>
}

function fieldsOf({ wanted, field }: { wanted: Wanted; field: (name: string) => string }): Record<string, string> {
  if (wanted.kind === 'postgres') return { dsn: field('dsn') }
  if (wanted.kind === 'clickhouse') return { dsn: field('dsn') }
  if (wanted.kind === 'convex') return { deployKey: field('deployKey') }
  if (wanted.kind === 'mcp' || wanted.kind === 'betterstack') return { token: field('token') }
  return {}
}

function isSignIn(wanted: Wanted): boolean {
  if (wanted.kind === 'mcp') return !wanted.token
  return SIGN_IN_KINDS.some((kind) => kind === wanted.kind)
}

function signInKind(wanted: Wanted['kind']) {
  return SIGN_IN_KINDS.find((kind) => kind === wanted)
}

function hostOf(url: string | undefined): string | undefined {
  return url && URL.canParse(url) ? new URL(url).host : undefined
}

function matches({ connection, wanted }: { connection: Connection; wanted: Wanted }): boolean {
  return connection.kind === wanted.kind && (wanted.kind !== 'mcp' || connection.account.split(' · ')[0] === hostOf(wanted.url))
}

function nameOf(wanted: Wanted): string {
  return wanted.name ?? titleOf(wanted.kind)
}

function brandOf(wanted: Wanted): BrandName {
  const brand = connectionBrand({ kind: wanted.kind, account: hostOf(wanted.url) ?? '', name: wanted.name })
  return isBrand(brand) ? brand : 'mcp'
}

function detailOf(wanted: Wanted): string {
  if (wanted.token) return 'token'
  if (wanted.kind === 'clickhouse' || wanted.kind === 'betterstack') return 'read only'
  if (wanted.kind === 'postgres') return wanted.permissions?.create === 'allow' || wanted.permissions?.update === 'allow' ? '' : 'read only'
  return hostOf(wanted.url) ?? ''
}
