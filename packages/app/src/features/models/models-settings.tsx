import { DialogTitle } from '@/components/ui/dialog'
import { PageHeader, DesktopNav } from '@/components/page-header'
import { memo, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AiMagicIcon, Search01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { SeatUsage } from '@openhut/common/admin/admin.ts'
import { KEY_MESSAGE, KEY_PROVIDERS, PROVIDERS, ProviderId, providerInfo, type Provider, type ProviderModel } from '@openhut/common/models/provider.ts'
import { Button, buttonVariants } from '@/components/ui/button'
import { Field, FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { CopyButton } from '@/components/copy-button'
import { ErrorNote } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { useAgents } from '@/lib/queries/agents'
import { EmptyState } from '@/components/empty-state'
import { afterPageChange, PhoneTitle } from '@/components/push-list'
import { PHONE, useMedia } from '@/lib/media'
import { Busy, DialogCard, InWindow, HINT, I, PILL, FIELD_TRIGGER, SettingsSkeleton, SetupSheet, Section, Status, ListNote, Row, Rows, TINT } from '@/components/kit'
import { ModelPicker } from '@/components/model-picker'
import { useMe } from '@/lib/queries/people'
import { useConfirming } from '@/components/confirm-button'
import { ModelSetup } from '@/lib/model-setup'
import { useCodexSignIn, useConnectProvider, useDisconnectProvider, useRefreshProvider, useSetModel, useAdmin, useCompleteSeatSignIn, useSeatUsage, useStartSeatSignIn } from '@/features/models/api'
import { useProviders, useSetDefaultModel } from '@/lib/queries/models'
import { consequence, count, describe, firstModel, foundNotice, glyphOf, matches, plural, updatedAgo, inUse } from '@/lib/models'
import { open, Redirect, useOpen } from '@/lib/router'
import { formValues } from '@/lib/form'
import { fieldError } from '@/lib/api-client'
import { Feedback } from '@/components/feedback'
import { cn } from '@/lib/utils'

let returningTo: ProviderId | undefined
const resetTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const FIRST_SHOWN = 10
const MIN_KEY = 8
const MAX_KEY = 400
const SUBSCRIPTIONS = PROVIDERS.filter((info) => info.kind === 'subscription')
const KEYS = KEY_PROVIDERS

// A cached admin may have been demoted. Wait for this observer's /me
// check before mounting a step that can start a sign-in on its own.
function useModelAdmin() {
  const me = useMe()
  if (!me.isFetchedAfterMount && me.isFetching) return undefined
  const role = me.isSuccess && !me.failureCount && me.isFetchedAfterMount ? me.data.user.role : undefined
  return role === 'owner' || role === 'admin'
}

export function ModelsSettings() {
  const editable = useModelAdmin()
  const admin = useAdmin()
  const dialog = useOpen()
  const providerQuery = useProviders()
  const providers = providerQuery.data
  const testModel = admin.data?.seat.mode === 'test'
  const usage = useSeatUsage(!!admin.data && !testModel && admin.data.seat.set)
  useEffect(() => {
    if (!providers || editable === undefined) return
    if (returningTo) document.querySelector<HTMLElement>(`[data-provider=${returningTo}]`)?.focus()
    returningTo = undefined
  }, [providers, editable])
  const none = !providers?.some((each) => each.connected)
  const used = inUse(providers)
  const row = (id: ProviderId) => {
    const provider = providers?.find((each) => each.id === id)
    return provider && <ProviderRow editable={!!editable} key={id} provider={provider} lead={none && id === 'claude'} used={used === id} note={provider.connected ? (id === 'claude' && usageLine(usage.data)) || notesOf({ provider, testModel }) : providerInfo(id).blurb} />
  }
  return <>
    <ErrorNote message={admin.error?.message} />
    {!providers && (providerQuery.error ? <ErrorNote message={providerQuery.error.message} /> : <SettingsSkeleton count={5} />)}
    {providers && <>
      <Section title="Your plans">
        <ListNote>{!none ? 'Your plan only runs the turns you start.' : editable ? 'Connect a plan so your agents can think.' : 'An admin can connect a plan for your team.'}</ListNote>
        <Rows>{SUBSCRIPTIONS.map((info) => row(info.id))}</Rows>
      </Section>
      <Section title="Team keys">
        <ListNote>Everyone shares these keys, and agents never see them.</ListNote>
        <Rows>{KEYS.map((info) => row(info.id))}</Rows>
      </Section>
      {!none && <DefaultModel editable={!!editable} providers={providers} />}
    </>}
    {dialog === 'seat' && <ClaudeStep />}
  </>
}

function ClaudeStep() {
  const admin = useModelAdmin()
  if (admin === undefined) return null
  return admin ? <SeatSignIn /> : <Redirect to="/settings/models" />
}

function DefaultModel({ providers, editable }: { providers: Provider[]; editable: boolean }) {
  const set = useSetDefaultModel()
  const value = (set.isPending ? set.variables : undefined) ?? firstModel(providers)
  return <Section title="New agents">
    <ListNote>New agents start on this model. Each agent can switch in its own settings.</ListNote>
    <Rows>
      <Row icon={<I icon={AiMagicIcon} size={20} className="text-hue-violet" />} title="Default model" wide>
        <ModelPicker key={editable ? 'edit' : 'view'} providers={providers} value={value} onPick={(key) => editable && key && !set.isPending && set.mutate(key)} disabled={!editable} className={FIELD_TRIGGER} label="Default model" row />
      </Row>
      <Feedback error={set.error} message="Couldn’t save the default model. Choose a model again." />
    </Rows>
  </Section>
}

export function UsageSettings({ hideEmpty = false }: { hideEmpty?: boolean }) {
  const admin = useAdmin()
  const testModel = admin.data?.seat.mode === 'test'
  const usage = useSeatUsage(!!admin.data && !testModel && admin.data.seat.set)
  if (usage.data?.windows.length) return <Limits usage={usage.data} />
  if (admin.isPending || usage.isLoading) return <SettingsSkeleton count={2} />
  if (admin.error || usage.error) return <ErrorNote message={admin.error?.message ?? usage.error?.message} />
  if (hideEmpty) return null
  return <EmptyState art="usage" title="No usage yet" line="You’ll see usage here when an agent uses your Claude plan." />
}

function notesOf({ provider, testModel }: { provider: Provider; testModel: boolean }) {
  if (provider.id === 'claude' && testModel) return 'Test model (development)'
  if (provider.kind === 'subscription') return 'Serves turns you start'
  return [plural({ count: provider.models.length, one: 'model', many: 'models' }), `${count(provider.models.filter((model) => model.on).length)} on`].join(' · ')
}

function ProviderRow({ editable, provider, note, lead, used }: { editable: boolean; provider: Provider; note: string; lead: boolean; used: boolean }) {
  const subscription = provider.kind === 'subscription'
  return <Row icon={<Glyph name={provider.id} size={20} />} title={<span className="phone:whitespace-normal phone:wrap-anywhere">{providerInfo(provider.id).short}</span>} note={<>{used ? `${note}, in use` : note}{provider.connected && <span className="hidden phone:inline phone:whitespace-nowrap">{` · ${subscription ? 'Signed in' : 'Connected'}`}</span>}</>}>
    {provider.connected && <span className="phone:hidden"><Status tone="on">{subscription ? 'Signed in' : 'Connected'}</Status></span>}
    {editable && (provider.connected
      ? <Button type="button" variant="ghost" className={cn(PILL, TINT)} data-provider={provider.id} onClick={() => { returningTo = provider.id; open(provider.id) }}>Manage</Button>
      : <Button type="button" variant={lead ? 'default' : 'ghost'} className={cn(PILL, TINT)} data-provider={provider.id} onClick={() => { returningTo = provider.id; open(provider.id === 'claude' ? 'seat' : provider.id) }}>{subscription ? 'Sign in' : 'Add key'}</Button>)}
  </Row>
}

export function ModelsStep({ id }: { id: ProviderId }) {
  const admin = useModelAdmin()
  if (admin === undefined) return <><StepTitle id={id}>{providerInfo(id).short}</StepTitle><SettingsSkeleton count={2} /></>
  return admin ? <ProviderStep id={id} /> : <Redirect to="/settings/models" />
}

function ProviderStep({ id }: { id: ProviderId }) {
  const inWindow = useContext(InWindow)
  const phone = useMedia(PHONE)
  const providers = useProviders()
  const provider = providers.data?.find((each) => each.id === id)
  const setup = useContext(ModelSetup)
  useEffect(() => {
    if (!matchMedia(PHONE).matches || !provider) return
    return afterPageChange(() => {
      const active = document.activeElement
      if (active === document.body || active?.matches('[role=dialog]')) {
        document.querySelector<HTMLElement>('[role=dialog]:not([inert]) header [data-back]')?.focus({ preventScroll: true })
      }
    })
  }, [provider])
  const [connected, setConnected] = useState<ProviderId>()
  const clearNotice = useCallback(() => setConnected(undefined), [])
  useEffect(() => {
    if (connected === id && provider?.connected && setup?.complete(id)) open()
  }, [id, connected, provider, setup])
  if (!provider || provider.connected) {
    const title = provider?.name ?? providerInfo(id).short
    const body = provider
      ? <Manage provider={provider} notice={connected === id ? foundNotice({ provider }) : ''} clearNotice={clearNotice} />
      : providers.isPending ? <SettingsSkeleton count={2} /> : <ErrorNote message={providers.error?.message ?? 'This model provider is unavailable.'} />
    // A provider opened from an agent picker can already be connected by the time it loads.
    if (!phone && !inWindow) return <DialogCard onClose={() => leave(id)} className="max-h-[calc(100vh-48px)] w-[640px] gap-0 overflow-hidden p-0">
      <PageHeader as={DialogTitle} title={title} className="mt-3" trailing={<DesktopNav onClick={() => leave(id)} />} />
      {body}
    </DialogCard>
    return <><StepTitle id={id}>{title}</StepTitle>{body}</>
  }
  if (id === 'claude') return <Redirect to="/settings/models" />
  const connect = id === 'codex'
    ? <CodexSignInStep onSignedIn={() => setConnected(id)} />
    : <ConnectKey provider={provider} onConnected={() => setConnected(id)} />
  return inWindow ? <div className="contents phone:flex phone:min-h-0 phone:flex-1 phone:flex-col">{connect}</div> : connect
}

export function leave(id: ProviderId) {
  if (location.pathname.endsWith('/settings/models')) returningTo = id
  open()
}

function backOf(id: ProviderId): string {
  return 'Models'
}

function StepTitle({ id, children }: { id: ProviderId; children: string }) {
  if (useMedia(PHONE)) return <PhoneTitle back={backOf(id)} title={children} onBack={() => leave(id)} />
  return <PageHeader title={children} className="mt-[26px] min-h-8 pr-14 pl-[26px]"
    leading={<DesktopNav back label={`Back to ${backOf(id)}`} onClick={() => leave(id)} />} />
}

function ConnectKey({ provider, onConnected }: { provider: Provider; onConnected: () => void }) {
  const info = providerInfo(provider.id)
  const connect = useConnectProvider()
  const [problem, setProblem] = useState<string>()
  const keyField = useRef<HTMLInputElement>(null)
  const baseError = fieldError(connect.error, 'baseUrl')
  const keyError = baseError === undefined ? connect.error?.message : undefined
  useEffect(() => { if (!matchMedia(PHONE).matches) keyField.current?.focus() }, [])
  return <SetupSheet brand={provider.id} title={`Connect ${info.short}`} blurb={info.keysAt ? `Paste an API key from ${info.keysAt}. OpenHut finds the models you can use.` : 'Any API that speaks OpenAI’s chat completions, like xAI, Groq, Mistral or your own server. OpenHut finds the models.'} safe="Takes a few seconds." onClose={() => leave(provider.id)}
    onSubmit={(event) => {
      const field = formValues(event)
      const apiKey = field('key').trim()
      setProblem(apiKey ? (apiKey.length < MIN_KEY ? KEY_MESSAGE : undefined) : 'Enter the key.')
      const baseUrl = provider.id === 'compatible' ? field('baseUrl').trim() : undefined
      if (apiKey.length >= MIN_KEY) connect.mutate({ id: provider.id, apiKey, baseUrl }, { onSuccess: onConnected })
    }}
    foot={<>
      <Button type="button" data-cancel variant="secondary" onClick={() => leave(provider.id)}>Cancel</Button>
      {connect.isPending ? <Busy label="Connecting…" /> : <Button type="submit">Connect</Button>}
    </>}>
    {provider.id === 'compatible' && <Field label="Base URL" strong hint="The address before /chat/completions." error={baseError}>
      {(control) => <Input {...control} mono type="url" name="baseUrl" required defaultValue={provider.baseUrl ?? ''} maxLength={300} autoComplete="off" spellCheck={false} placeholder="e.g. https://api.x.ai/v1" />}
    </Field>}
    <Field label="API key" strong hint="Stays on this server. Agents never see it." error={problem ?? keyError}>
      {(control) => <Input {...control} ref={keyField} mono type="password" name="key" maxLength={MAX_KEY} autoComplete="off" spellCheck={false} placeholder={info.keyHint ?? undefined} onInput={() => { setProblem(undefined); connect.reset() }} />}
    </Field>
  </SetupSheet>
}

function CodexSignInStep({ onSignedIn }: { onSignedIn: () => void }) {
  const cancel = () => leave('codex')
  const { signIn, error, restart } = useCodexSignIn(onSignedIn)
  return <SetupSheet brand="codex" title="ChatGPT" blurb="Sign in with your ChatGPT plan. One for this whole install." error={error?.message} onClose={cancel}
    foot={<><Button type="button" variant="ghost" onClick={cancel}>Cancel</Button>{error && <Button type="button" onClick={restart}>Start again</Button>}</>}>
    <div className="flex items-center gap-3 rounded-lg bg-sidebar py-3 pr-3 pl-4">
      <span className="flex-1 font-mono text-[24px] tracking-[.08em]" aria-label="Sign-in code">{signIn?.userCode ?? '····-····'}</span>
      {signIn && <CopyButton text={signIn.userCode} label="Copy" variant="ghost" className={PILL} />}
    </div>
    {signIn && <a href={signIn.url} target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: 'default' }), 'h-10 justify-center phone:h-11')}>Sign in with ChatGPT</a>}
    {!error && <span className="inline-flex items-center gap-2 text-[13px] text-mute"><Spinner />{signIn ? 'Enter the code above, then come back.' : 'Getting a code…'}</span>}
  </SetupSheet>
}

function Manage({ provider, notice, clearNotice }: { provider: Provider; notice: string; clearNotice: () => void }) {
  const info = providerInfo(provider.id)
  const admin = useAdmin().data
  const agents = useAgents().data ?? []
  const refresh = useRefreshProvider()
  const disconnect = useDisconnectProvider((id) => { if (new URLSearchParams(location.search).get('open') === id) leave(id) })
  const { confirming, setConfirming, box } = useConfirming()
  const confirmFocus = useRef<HTMLButtonElement>(null)
  const wasConfirming = useRef(false)
  useEffect(() => {
    const returning = wasConfirming.current
    wasConfirming.current = confirming
    if (!confirming && !returning) return
    return afterPageChange(() => {
      const active = document.activeElement
      if (confirming || box.current?.contains(active) || active === document.body || active?.matches('[role=dialog]')) {
        confirmFocus.current?.focus()
      }
    })
  }, [confirming, box])
  const [query, setQuery] = useState('')
  const [only, setOnly] = useState(false)
  const [all, setAll] = useState(false)
  const modelList = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!all) return
    return afterPageChange(() => {
      const firstAdded = modelList.current?.querySelectorAll<HTMLElement>('[role=switch]')[FIRST_SHOWN]
      firstAdded?.focus({ preventScroll: true })
      firstAdded?.scrollIntoView({ block: 'center' })
    })
  }, [all])
  const clearStatus = useCallback(() => {
    clearNotice()
    refresh.reset()
  }, [clearNotice, refresh.reset])
  const subscription = provider.kind === 'subscription'
  const off = subscription ? 'Sign out' : 'Disconnect'
  const fixed = provider.id === 'claude'
  const keepsSignedIn = fixed && admin?.seat.mode === 'test'
  const effect = consequence({ agents, id: provider.id })
  const shown = provider.models.filter((model) => (!only || model.on) && matches({ model, query }))
  const visible = query.trim() || all ? shown : shown.slice(0, FIRST_SHOWN)
  const updated = updatedAgo(provider.updatedAt)
  const phone = useMedia(PHONE)
  const metadata = <>{provider.keyHint && <span className="font-mono">{provider.keyHint}</span>}{provider.keyHint && updated && ' · '}{updated && `updated ${updated}`}</>
  const question = `${off}${subscription ? ' of' : ''} ${info.short}?`
  const actions = confirming
    ? <>
      <Button ref={confirmFocus} type="button" variant="secondary" className={PILL} onClick={() => setConfirming(false)}>Cancel</Button>
      <Button type="button" variant="destructive" className={PILL} disabled={disconnect.isPending} onClick={() => disconnect.mutate(provider.id)}>{off}</Button>
    </>
    : <>
      {!fixed && <Button type="button" variant="ghost" className={PILL} disabled={refresh.isPending} onClick={() => { clearNotice(); refresh.mutate(provider.id) }}>{refresh.isPending ? 'Refreshing…' : 'Refresh models'}</Button>}
      {!keepsSignedIn && <Button ref={confirmFocus} type="button" variant="destructive-ghost" className={PILL} onClick={() => setConfirming(true)}>{off}</Button>}
    </>
  return <div className="no-scrollbar fade-b flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto px-6 pt-[18px] pb-10 phone:gap-3 phone:px-4 phone:pt-0 phone:pb-6">
    {!phone ? <div ref={box}><Rows>
      <Row wide={!fixed || confirming} icon={<Glyph name={provider.id} size={20} />} title={confirming ? question : provider.name}
        note={confirming ? effect : metadata}>
        {actions}
      </Row>
    </Rows></div> : (confirming || provider.keyHint || updated || !keepsSignedIn) && <div ref={box} className="flex flex-wrap items-center gap-2 px-2.5 phone:px-0">
      {(confirming || provider.keyHint || updated) && <div className="min-w-0 flex-auto basis-48 text-[13px] wrap-anywhere text-mute">
        {confirming ? <><div className="text-sm font-medium text-ink">{question}</div>{effect}</> : metadata}
      </div>}
      <div className="flex flex-wrap gap-2 empty:hidden">{actions}</div>
    </div>}
    <Feedback error={disconnect.error} message="Couldn’t confirm the disconnection. Check the provider and try again." />
    <Feedback error={refresh.error} message="Couldn’t get the latest models. Try Refresh models again." />
    {notice && <p role="status" className="m-0 flex items-center gap-2 px-2.5 text-[13px]/[18px] text-body"><I icon={Tick02Icon} size={16} className="text-success-foreground" />{notice}</p>}
    {refresh.isSuccess && !notice && <p role="status" className="m-0 flex items-center gap-2 px-2.5 text-[13px]/[18px] text-body"><I icon={Tick02Icon} size={16} className="text-success-foreground" />Up to date. {plural({ count: provider.models.length, one: 'model', many: 'models' })}.</p>}
    <div ref={modelList} className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <I icon={Search01Icon} size={16} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-mute" />
          <Input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${plural({ count: provider.models.length, one: 'model', many: 'models' })}`} autoComplete="off" aria-label="Search models" className="h-9 pl-8 phone:h-11 phone:text-[16px]" />
        </div>
        <ToggleGroup className="phone:[&>button]:min-h-11 phone:[&>button]:min-w-11 phone:[&>button]:justify-center" variant={phone ? 'segmented' : undefined} value={only ? 'on' : 'all'} onPick={(value) => setOnly(value === 'on')} aria-label="Filter"><ToggleGroupItem value="all">All</ToggleGroupItem><ToggleGroupItem value="on">On</ToggleGroupItem></ToggleGroup>
      </div>
      <p className={cn(HINT, 'px-2.5 pt-2.5 pb-1')}>Models you turn off are hidden when you choose an agent’s model.</p>
      <Rows>
        {visible.map((model) => <ModelRow key={model.id} provider={provider} model={model} onSwitch={clearStatus} />)}
        {!shown.length && <p className="m-0 px-2.5 py-1 text-xs text-mute">No models match.</p>}
      </Rows>
      {!query.trim() && !all && shown.length > FIRST_SHOWN && <div className="px-2.5 pt-1.5"><Button type="button" variant="link" className="text-xs phone:min-h-11" onClick={() => setAll(true)}>Show all {count(shown.length)}</Button></div>}
    </div>
  </div>
}

const ModelRow = memo(function ModelRow({ provider, model, onSwitch }: { provider: Provider; model: ProviderModel; onSwitch: () => void }) {
  const setModel = useSetModel()
  const toggle = (on: boolean) => {
    onSwitch()
    setModel.mutate({ id: provider.id, model: model.id, on })
  }
  const note = describe({ provider, model })
  const id = provider.id === 'openrouter' ? <><span className="font-mono">{model.id}</span>{note && ' · '}</> : null
  return <Row icon={<Glyph name={glyphOf({ provider: provider.id, model: model.id })} size={16} />} title={model.name} note={<>{id}{note}<Feedback error={setModel.error} message="Couldn’t save this model change. Check the switch and try again." /></>}>
    <Switch disabled={setModel.isPending} checked={model.on} aria-label={model.name} onCheckedChange={toggle} />
  </Row>
}, (a, b) => a.model === b.model && a.provider.id === b.provider.id && a.onSwitch === b.onSwitch)

const LIMITS = { five_hour: '5-hour limit', seven_day: 'Weekly limit' }

function Limits({ usage }: { usage: SeatUsage }) {
  return <Section title="Claude plan">
    <Rows>{usage.windows.map((window) => <Row key={window.kind} icon={<Glyph name="claude" size={20} />} title={LIMITS[window.kind]} note={window.resetsAt ? `Resets ${resetTime.format(new Date(window.resetsAt))}` : undefined}>
      <span className="text-mute tabular-nums">{Math.round(window.percent)}% used</span>
    </Row>)}</Rows>
  </Section>
}

function usageLine(usage: SeatUsage | undefined) {
  const fiveHour = usage?.windows.find((each) => each.kind === 'five_hour')
  if (!fiveHour) return undefined
  const reset = fiveHour.resetsAt ? `, resets at ${resetTime.format(new Date(fiveHour.resetsAt))}` : ''
  return `${Math.round(fiveHour.percent)}% of your 5-hour limit used${reset}`
}

const DOWNLOAD_POLL_MS = 1000

type AgentStepsProps = { step: ProviderId | undefined; signing: boolean; prepare: boolean; onSigned: () => void }

export function NewAgentSteps(props: AgentStepsProps) {
  const admin = useModelAdmin()
  const { step, signing, onSigned } = props
  useEffect(() => {
    if (admin !== false) return
    if (step) open()
    else if (signing) onSigned()
  }, [admin, step, signing, onSigned])
  return admin ? <AgentSteps {...props} /> : null
}

function AgentSteps({ step, signing, prepare, onSigned }: AgentStepsProps) {
  const setup = useContext(ModelSetup)
  const seat = useStartSeatSignIn()
  const { mutate, isIdle } = seat
  useEffect(() => { if (prepare && !signing && isIdle) mutate() }, [prepare, signing, isIdle, mutate])
  return <>
    {signing && <SeatSignIn start={seat} onClose={onSigned} onDone={() => { setup?.complete('claude'); onSigned() }} />}
    {step && step !== 'claude' && <ProviderStep key={step} id={step} />}
  </>
}

function SeatSignIn({ start: prepared, onClose = () => open(), onDone = () => open() }: { start?: ReturnType<typeof useStartSeatSignIn>; onClose?: () => void; onDone?: () => void }) {
  const phone = useMedia(PHONE)
  const own = useStartSeatSignIn()
  const start = prepared ?? own
  const complete = useCompleteSeatSignIn()
  const started = useRef(false)
  const code = useRef<HTMLInputElement>(null)
  const [picked, setPicked] = useState(false)
  const [opened, setOpened] = useState(false)
  const { mutate, isIdle, isError } = start
  useEffect(() => {
    if (started.current || !(isIdle || isError)) return
    started.current = true
    mutate()
  }, [mutate, isIdle, isError])
  const signIn = start.data
  useEffect(() => {
    const pick = () => void navigator.clipboard.readText().then((text) => {
      const found = text.trim()
      if (!code.current || code.current.value || !/^\S{10,}$/.test(found) || /^https?:/.test(found)) return
      code.current.value = found
      setPicked(true)
    }, () => undefined)
    addEventListener('focus', pick)
    return () => removeEventListener('focus', pick)
  }, [])
  const admin = useAdmin()
  const { refetch } = admin
  const waiting = start.isPending
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => { void refetch() }, DOWNLOAD_POLL_MS)
    return () => clearInterval(timer)
  }, [waiting, refetch])
  const download = admin.data?.seat.download
  return <DialogCard phoneTitle="Claude" className="w-[520px]" onClose={onClose}>
    <form className="contents" onSubmit={(event) => signIn && complete.mutate({ id: signIn.id, code: formValues(event)('code') }, { onSuccess: onDone })}>
      {!phone && <PageHeader as={DialogTitle} title={<><Glyph name="claude" size={20} />Claude</>}
        trailing={<DesktopNav onClick={onClose} />} className="mb-0 px-0" />}
      <p className="m-0 text-[13px]/[18px] text-body">{opened ? <>Press <b>Authorize</b> on claude.ai, then paste the code here.</> : 'Sign in with your Claude plan. One for this whole install.'}</p>
      {start.error && <FieldError>{start.error.message}</FieldError>}
      {!opened && !start.error && (signIn?.url
        ? <a href={signIn.url} target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: 'default' }), 'h-10 justify-center phone:h-11')} onClick={() => setOpened(true)}>Sign in with Claude</a>
        : <span className="inline-flex items-center gap-2 text-[13px] text-mute"><Spinner />{download ? `Getting Claude Code ready · ${download.total ? Math.floor((download.done / download.total) * 100) : 0}%` : 'Getting ready…'}</span>)}
      {opened && <>
        <Input ref={code} mono name="code" required minLength={10} autoComplete="off" spellCheck={false} aria-label="Code from claude.ai" placeholder="Paste the code from claude.ai" className="phone:h-11 phone:shrink-0 phone:text-[16px]" autoFocus={!phone} onInput={() => setPicked(false)} />
        {picked && <p className="m-0 -mt-1 text-xs text-mute">Pasted your code from claude.ai.</p>}
        {complete.error && <FieldError>{complete.error.message}</FieldError>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={complete.isPending}>{complete.isPending ? 'Connecting…' : 'Connect'}</Button></div>
      </>}
    </form>
  </DialogCard>
}
