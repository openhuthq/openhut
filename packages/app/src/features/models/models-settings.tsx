import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { AiMagicIcon, ArrowLeft01Icon, Search01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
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
import { PhoneTitle } from '@/components/push-list'
import { PHONE, useMedia } from '@/lib/media'
import { Busy, DialogCard, HINT, I, PILL, ROW, ROW_VALUE, SetupSheet, Section, Status, CardTitle, ListNote, Row, Rows, TINT } from '@/components/kit'
import { ModelPicker, ModelValue } from '@/components/model-picker'
import { useIsAdmin } from '@/lib/queries/people'
import { useConfirming } from '@/components/confirm-button'
import { useCodexSignIn, useConnectProvider, useDisconnectProvider, useFoundNotice, useRefreshProvider, useSetModel, useAdmin, useCompleteSeatSignIn, useSeatUsage, useStartSeatSignIn } from '@/features/models/api'
import { useProviders, useSetDefaultModel } from '@/lib/queries/models'
import { consequence, count, describe, firstModel, glyphOf, matches, plural, updatedAgo, inUse } from '@/lib/models'
import { open, Redirect, useOpen } from '@/lib/router'
import { formValues } from '@/lib/form'
import { fieldError } from '@/lib/api-client'
import { toastError } from '@/lib/toast'
import { cn } from '@/lib/utils'

let returningTo: ProviderId | undefined
const resetTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const FIRST_SHOWN = 10
const MIN_KEY = 8
const MAX_KEY = 400
const SUBSCRIPTIONS = PROVIDERS.filter((info) => info.kind === 'subscription')
const KEYS = KEY_PROVIDERS

export function ModelsSettings() {
  const admin = useAdmin()
  const dialog = useOpen()
  const providers = useProviders().data
  const testModel = admin.data?.seat.mode === 'test'
  const usage = useSeatUsage(!!admin.data && !testModel && admin.data.seat.set)
  useEffect(() => {
    if (returningTo) document.querySelector<HTMLElement>(`[data-provider=${returningTo}]`)?.focus()
    returningTo = undefined
  }, [providers])
  const none = !providers?.some((each) => each.connected)
  const used = inUse(providers)
  const row = (id: ProviderId) => {
    const provider = providers?.find((each) => each.id === id)
    return provider && <ProviderRow key={id} provider={provider} lead={none && id === 'claude'} used={used === id} note={provider.connected ? (id === 'claude' && usageLine(usage.data)) || notesOf({ provider, testModel }) : providerInfo(id).blurb} />
  }
  return <>
    <ErrorNote message={admin.error?.message} />
    {providers && <>
      <Section title="Your plans">
        <ListNote>{none ? 'Connect a plan so your agents can think.' : 'Your plan only runs the turns you start.'}</ListNote>
        <Rows>{SUBSCRIPTIONS.map((info) => row(info.id))}</Rows>
      </Section>
      <Section title="Team keys">
        <ListNote>Everyone shares these keys, and agents never see them.</ListNote>
        <Rows>{KEYS.map((info) => row(info.id))}</Rows>
      </Section>
      {!none && <DefaultModel providers={providers} />}
    </>}
    {dialog === 'seat' && <SeatSignIn />}
  </>
}

function DefaultModel({ providers }: { providers: Provider[] }) {
  const admin = useIsAdmin()
  const set = useSetDefaultModel()
  const value = (set.isPending ? set.variables : undefined) ?? firstModel(providers)
  return <Section title="New agents">
    <ListNote>New agents start on this model. Each agent can switch in its own settings.</ListNote>
    <Rows>
      <ModelPicker providers={providers} value={value} onPick={(key) => key && set.mutate(key, { onError: toastError })} disabled={!admin} className={ROW} label="Default model" row>
        <I icon={AiMagicIcon} size={15} className="text-mute" />Default model<span className={ROW_VALUE}><ModelValue providers={providers} value={value} /></span>
      </ModelPicker>
    </Rows>
  </Section>
}

export function UsageSettings() {
  const admin = useAdmin()
  const testModel = admin.data?.seat.mode === 'test'
  const usage = useSeatUsage(!!admin.data && !testModel && admin.data.seat.set)
  if (usage.data?.windows.length) return <Limits usage={usage.data} />
  if (usage.isLoading) return null
  return <EmptyState art="usage" title="No usage yet" line="How much of your Claude plan’s limits is used shows here once an agent uses it." />
}

function notesOf({ provider, testModel }: { provider: Provider; testModel: boolean }) {
  if (provider.id === 'claude' && testModel) return 'Test model (development)'
  if (provider.kind === 'subscription') return 'Serves turns you start'
  return [plural({ count: provider.models.length, one: 'model', many: 'models' }), `${count(provider.models.filter((model) => model.on).length)} on`].join(' · ')
}

function ProviderRow({ provider, note, lead, used }: { provider: Provider; note: string; lead: boolean; used: boolean }) {
  const subscription = provider.kind === 'subscription'
  return <Row icon={<Glyph name={provider.id} size={20} />} title={providerInfo(provider.id).short} note={<span className="phone:line-clamp-2">{used ? `${note}, in use` : note}{provider.connected && <span className="hidden phone:inline">{` · ${subscription ? 'Signed in' : 'Connected'}`}</span>}</span>}>
    {provider.connected
      ? <><span className="phone:hidden"><Status tone="on">{subscription ? 'Signed in' : 'Connected'}</Status></span><Button type="button" variant="ghost" className={cn(PILL, TINT)} data-provider={provider.id} onClick={() => { returningTo = provider.id; open(provider.id) }}>Manage</Button></>
      : <Button type="button" variant={lead ? 'default' : 'ghost'} className={cn(PILL, TINT)} data-provider={provider.id} onClick={() => { returningTo = provider.id; open(provider.id === 'claude' ? 'seat' : provider.id) }}>{subscription ? 'Sign in' : 'Add key'}</Button>}
  </Row>
}

export function ModelsStep({ id }: { id: ProviderId }) {
  const provider = useProviders().data?.find((each) => each.id === id)
  const found = useFoundNotice()
  const [notice, setNotice] = useState('')
  const clearNotice = useCallback(() => setNotice(''), [])
  if (!provider) return <div className="flex-1" />
  if (provider.connected) return <Manage provider={provider} notice={notice} clearNotice={clearNotice} />
  if (id === 'claude') return <Redirect to="/settings/models" />
  if (id === 'codex') return <CodexSignInStep onSignedIn={() => setNotice(found(id))} />
  return <ConnectKey provider={provider} onConnected={() => setNotice(found(id))} />
}

export function leave(id: ProviderId) {
  returningTo = id
  open()
}

function backOf(id: ProviderId): string {
  return 'Models'
}

function StepTitle({ id, children }: { id: ProviderId; children: string }) {
  return <>
    <div className="hidden shrink-0 pt-4 phone:block"><PhoneTitle back={backOf(id)} title={children} onBack={() => leave(id)} /></div>
    <h2 className="m-0 flex shrink-0 items-center gap-2 pt-[26px] pr-[52px] pb-1.5 pl-[26px] text-base/[22px] font-medium phone:hidden">
      <Button variant="ghost" type="button" data-back size="icon-sm" aria-label={`Back to ${backOf(id)}`} title="Back" onClick={() => leave(id)}><I icon={ArrowLeft01Icon} size={16} /></Button>{children}
    </h2>
  </>
}

function ConnectKey({ provider, onConnected }: { provider: Provider; onConnected: () => void }) {
  const info = providerInfo(provider.id)
  const connect = useConnectProvider()
  const [problem, setProblem] = useState<string>()
  const keyField = useRef<HTMLInputElement>(null)
  const baseError = fieldError(connect.error, 'baseUrl')
  const keyError = baseError === undefined ? connect.error?.message : undefined
  useEffect(() => keyField.current?.focus(), [])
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
    {signIn && <a href={signIn.url} target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: 'default' }), 'h-10 justify-center')}>Sign in with ChatGPT</a>}
    {!error && <span className="inline-flex items-center gap-2 text-[13px] text-mute"><Spinner />{signIn ? 'Enter the code above, then come back.' : 'Getting a code…'}</span>}
  </SetupSheet>
}

function Manage({ provider, notice, clearNotice }: { provider: Provider; notice: string; clearNotice: () => void }) {
  const info = providerInfo(provider.id)
  const admin = useAdmin().data
  const agents = useAgents().data ?? []
  const refresh = useRefreshProvider()
  const disconnect = useDisconnectProvider()
  const setModel = useSetModel()
  const { confirming, setConfirming, box } = useConfirming()
  const [query, setQuery] = useState('')
  const [only, setOnly] = useState(false)
  const [all, setAll] = useState(false)
  const toggle = useCallback((model: string, on: boolean) => {
    clearNotice()
    setModel.mutate({ id: provider.id, model, on }, { onError: toastError })
  }, [clearNotice, setModel.mutate, provider.id])
  const subscription = provider.kind === 'subscription'
  const off = subscription ? 'Sign out' : 'Disconnect'
  const fixed = provider.id === 'claude'
  const keepsSignedIn = fixed && admin?.seat.mode === 'test'
  const effect = consequence({ agents, id: provider.id })
  const shown = provider.models.filter((model) => (!only || model.on) && matches({ model, query }))
  const visible = query.trim() || all ? shown : shown.slice(0, FIRST_SHOWN)
  const updated = updatedAgo(provider.updatedAt)
  const phone = useMedia(PHONE)
  return <div className="flex min-h-0 flex-1 flex-col">
    <StepTitle id={provider.id}>{provider.name}</StepTitle>
    <div className="no-scrollbar fade-b flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto px-6 pt-[18px] pb-10 phone:gap-5 phone:px-4 phone:pt-2 phone:pb-[calc(var(--safe-bottom)+24px)]">
      <div ref={box}><Rows><Row icon={<Glyph name={provider.id} size={20} />} title={confirming ? `${off}${subscription ? ' of' : ''} ${info.short}?` : provider.name}
        note={confirming ? effect : <>{provider.keyHint && <span className="font-mono">{provider.keyHint}</span>}{provider.keyHint && updated && ' · '}{updated && `updated ${updated}`}</>}>
        {confirming
          ? <>
            <Button type="button" variant="secondary" className={PILL} onClick={() => setConfirming(false)}>Cancel</Button>
            <Button type="button" variant="destructive" className={PILL} disabled={disconnect.isPending} onClick={() => { leave(provider.id); disconnect.mutate(provider.id) }}>{off}</Button>
          </>
          : <>
            {!fixed && <Button type="button" variant="ghost" className={PILL} disabled={refresh.isPending} onClick={() => { clearNotice(); refresh.mutate(provider.id, { onError: toastError }) }}>{refresh.isPending ? 'Refreshing…' : 'Refresh models'}</Button>}
            {!keepsSignedIn && <Button type="button" variant="destructive" className={PILL} onClick={() => setConfirming(true)}>{off}</Button>}
          </>}
      </Row></Rows></div>
      {notice && <p role="status" className="m-0 flex items-center gap-2 px-2.5 text-[13px]/[18px] text-body"><I icon={Tick02Icon} size={16} className="text-success-foreground" />{notice}</p>}
      {refresh.isSuccess && !notice && <p role="status" className="m-0 flex items-center gap-2 px-2.5 text-[13px]/[18px] text-body"><I icon={Tick02Icon} size={16} className="text-success-foreground" />Up to date. {plural({ count: provider.models.length, one: 'model', many: 'models' })}.</p>}
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <I icon={Search01Icon} size={16} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-mute" />
            <Input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${plural({ count: provider.models.length, one: 'model', many: 'models' })}`} autoComplete="off" aria-label="Search models" className="h-9 pl-8 phone:h-11 phone:text-[16px]" />
          </div>
          <ToggleGroup variant={phone ? 'segmented' : undefined} value={only ? 'on' : 'all'} onPick={(value) => setOnly(value === 'on')} aria-label="Filter"><ToggleGroupItem value="all">All</ToggleGroupItem><ToggleGroupItem value="on">On</ToggleGroupItem></ToggleGroup>
        </div>
        <p className={cn(HINT, 'px-2.5 pt-2.5 pb-1')}>Models you turn off are hidden when you choose an agent’s model.</p>
        <Rows>
          {visible.map((model) => <ModelRow key={model.id} provider={provider} model={model} onSwitch={toggle} />)}
          {!shown.length && <p className="m-0 px-2.5 py-1 text-xs text-mute">No models match.</p>}
        </Rows>
        {!query.trim() && !all && shown.length > FIRST_SHOWN && <div className="px-2.5 pt-1.5"><Button type="button" variant="link" className="text-xs" onClick={() => setAll(true)}>Show all {count(shown.length)}</Button></div>}
      </div>
    </div>
  </div>
}

const ModelRow = memo(function ModelRow({ provider, model, onSwitch }: { provider: Provider; model: ProviderModel; onSwitch: (model: string, on: boolean) => void }) {
  const note = describe({ provider, model })
  const id = provider.id === 'openrouter' ? <><span className="font-mono">{model.id}</span>{note && ' · '}</> : null
  return <Row icon={<Glyph name={glyphOf({ provider: provider.id, model: model.id })} size={16} />} title={model.name} note={<>{id}{note}</>}>
    <Switch checked={model.on} aria-label={model.name} onCheckedChange={(on) => onSwitch(model.id, on)} />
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

export function NewAgentSteps({ step, signing, prepare, onSigned }: { step: ProviderId | undefined; signing: boolean; prepare: boolean; onSigned: () => void }) {
  const seat = useStartSeatSignIn()
  const { mutate, isIdle } = seat
  useEffect(() => { if (prepare && isIdle) mutate() }, [prepare, isIdle, mutate])
  return <>
    {signing && <SeatSignIn start={seat} onClose={onSigned} onDone={onSigned} />}
    {step && step !== 'claude' && <ModelsStep id={step} />}
  </>
}

export function SeatSignIn({ start: prepared, onClose = () => open(), onDone = () => open() }: { start?: ReturnType<typeof useStartSeatSignIn>; onClose?: () => void; onDone?: () => void }) {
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
  return <DialogCard className="w-[520px]" onClose={onClose}>
    <form className="contents" onSubmit={(event) => signIn && complete.mutate({ id: signIn.id, code: formValues(event)('code') }, { onSuccess: onDone })}>
      <div className="flex items-center gap-2.5"><span className="grid size-9 place-items-center rounded-lg bg-[#D97757]/12"><Glyph name="claude" size={20} /></span><CardTitle>Claude</CardTitle></div>
      <p className="m-0 text-[13px]/[18px] text-body">{opened ? <>Press <b>Authorize</b> on claude.ai, then paste the code here.</> : 'Sign in with your Claude plan. One for this whole install.'}</p>
      {start.error && <FieldError>{start.error.message}</FieldError>}
      {!opened && !start.error && (signIn?.url
        ? <a href={signIn.url} target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: 'default' }), 'h-10 justify-center')} onClick={() => setOpened(true)}>Sign in with Claude</a>
        : <span className="inline-flex items-center gap-2 text-[13px] text-mute"><Spinner />{download ? `Getting Claude Code ready · ${download.total ? Math.floor((download.done / download.total) * 100) : 0}%` : 'Getting ready…'}</span>)}
      {opened && <>
        <Input ref={code} mono name="code" required minLength={10} autoComplete="off" spellCheck={false} aria-label="Code from claude.ai" placeholder="Paste the code from claude.ai" autoFocus onInput={() => setPicked(false)} />
        {picked && <p className="m-0 -mt-1 text-xs text-mute">Pasted your code from claude.ai.</p>}
        {complete.error && <FieldError>{complete.error.message}</FieldError>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={complete.isPending}>{complete.isPending ? 'Connecting…' : 'Connect'}</Button></div>
      </>}
    </form>
  </DialogCard>
}
