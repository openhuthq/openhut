import { PageHeader } from '@/components/ui/page-header'
import { PhoneNav } from '@/components/phone-nav'
import { PushPage } from '@/components/push-list'
import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight01Icon, Search01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { EFFORT_NAMES, EFFORTS, modelKey, PROVIDERS, providerInfo, reasons, type Effort, type Provider, type ProviderId } from '@openhut/common/models/provider.ts'
import { Glyph } from '@/components/glyph'
import { I } from '@/components/ui/icon'
import type { ModelPickerProps } from '@/components/model-picker'
import { Button } from '@/components/ui/button'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { find, glyphOf, matches, prices } from '@/lib/models'
import { cn } from '@/lib/utils'

const ROW = 'flex min-h-14 w-full items-center gap-3 border-0 border-b border-hair bg-transparent px-3 py-2 text-left text-[16px] [overflow-wrap:anywhere] focus-visible:bg-picked'

export function PhoneModelPicker(props: ModelPickerProps) {
  const { providers, value, label, none, disabled, className, children, effort } = props
  const [open, setOpen] = useState(false)
  const localTrigger = useRef<HTMLButtonElement>(null)
  const trigger = props.ref ?? localTrigger
  const { split, model } = find({ providers, key: value })
  const description = split ? [model?.name ?? split.model, providerInfo(split.provider).short, effort && reasons(split.provider) && EFFORT_NAMES[effort]].filter(Boolean).join(', ') : none?.name ?? 'Choose a model'
  return <>
    <Button ref={trigger} variant={props.variant === 'field' ? 'field' : 'secondary'} size="sm" className={cn(className ?? 'w-full min-w-0 justify-between', 'phone:h-auto phone:py-1.5')} disabled={disabled}
      aria-haspopup="dialog" aria-expanded={open} aria-label={`${label}: ${description}`} onClick={() => setOpen(true)}>
      {children}
    </Button>
    {open && !disabled && <PickerDialog {...props} close={() => { setOpen(false); trigger.current?.focus({ preventScroll: true }) }} />}
  </>
}

// The portal mounts after its owner. Track web keyboards on the mounted element.
// Dialog already subtracts native keyboard insets, so cap the height instead of subtracting twice.
function fitViewport(element: HTMLDivElement | null) {
  const viewport = window.visualViewport
  if (!viewport || !element) return
  const resize = () => { element.style.maxHeight = viewport.scale === 1 ? `calc(${viewport.height}px - env(safe-area-inset-top))` : '' }
  resize()
  viewport.addEventListener('resize', resize)
  return () => viewport.removeEventListener('resize', resize)
}

function PickerDialog({ providers, only, except, value, onSetUp, onPick, onEffort, effort, none, phoneTitle, label, close }: ModelPickerProps & { close: () => void }) {
  const { split, model } = find({ providers, key: value })
  const [shown, show] = useState<ProviderId | undefined>(only ?? split?.provider)
  const offered = PROVIDERS.filter(({ id }) => (!only || id === only) && id !== except)
  const connected = (id: ProviderId) => providers?.find((p) => p.id === id && p.connected)
  const provider = shown && offered.some(({ id }) => id === shown) && connected(shown)
  const navigation = useRef<HTMLButtonElement>(null)
  const choices = useRef<HTMLDivElement>(null)
  const previous = useRef<{ id: string; top: number } | null>(null)
  useLayoutEffect(() => {
    const list = choices.current
    const saved = previous.current
    if (list && saved) {
      list.scrollTop = saved.top
      const choice = list.querySelector<HTMLButtonElement>(`[data-provider="${CSS.escape(saved.id)}"]`)
      if (choice && !choice.disabled) return choice.focus({ preventScroll: true })
    }
    navigation.current?.focus({ preventScroll: true })
  }, [shown])
  return <Dialog size="full" nested onClose={close} className="flex-col">
    <div ref={fitViewport} data-model-picker className="model-picker relative flex min-h-0 flex-1 flex-col overflow-clip [container-type:size]">
      {only && provider ? <>
        <PageHeader as={DialogTitle} title={phoneTitle ?? label} leading={<PhoneNav ref={navigation} onClick={close} />} />
        <PhoneModels key={provider.id} provider={provider} value={value} effort={onEffort && reasons(provider.id) ? effort : undefined}
          onPick={(key, draft) => { close(); onPick(key, draft) }} />
      </> : <>
        <section className="flex min-h-0 flex-1 flex-col">
          <PageHeader as={DialogTitle} title={phoneTitle ?? label}
            leading={<PhoneNav ref={navigation} onClick={close} />} />
          <div ref={choices} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3">
            {none && <button type="button" className={ROW} aria-pressed={value === null} onClick={() => { close(); if (value !== null) onPick(null) }}>{none.icon}{none.name}{value === null && <Check />}</button>}
            {(['subscription', 'key'] as const).map((kind) => {
              const group = offered.filter((info) => info.kind === kind)
              return group.length > 0 && <div key={kind}>
                <h3 className="mx-3 mt-4 mb-1 text-[14px] font-medium text-mute">{kind === 'subscription' ? 'Subscriptions' : 'API keys'}</h3>
                {group.map(({ id, short }) => {
                  const ready = connected(id)
                  const current = split?.provider === id && model?.on
                  return <button type="button" key={id} data-provider={id} aria-current={current || undefined} disabled={!ready && (!providers || !onSetUp)} className={cn(ROW, 'disabled:text-mute')} onClick={() => {
                    if (ready) { previous.current = { id, top: choices.current?.scrollTop ?? 0 }; show(id) }
                    else { close(); onSetUp?.(id) }
                  }}>
                    <Glyph name={id} size={20} />
                    <span className="min-w-0 flex-1">{short}{current && <span className="block text-[14px] text-mute">{model.name}</span>}</span>
                    {current && <Check />}
                    {ready ? <I icon={ArrowRight01Icon} /> : <span className="text-[14px]">{providers && (onSetUp ? 'Connect' : 'Not set up')}</span>}
                  </button>
                })}
              </div>
            })}
          </div>
        </section>
        {provider && <PushPage key={provider.id} back={phoneTitle ?? label} label={providerInfo(provider.id).short} onBack={() => show(undefined)}>
          <PhoneModels provider={provider} value={value} effort={onEffort && reasons(provider.id) ? effort : undefined}
            onPick={(key, draft) => { close(); onPick(key, draft) }} />
        </PushPage>}
      </>}
    </div>
  </Dialog>
}

function Check() {
  return <span className="ml-auto grid size-6 shrink-0 place-items-center rounded-full bg-primary text-white"><I icon={Tick02Icon} size={18} /></span>
}

function PhoneModels({ provider, value, effort, onPick }: Pick<ModelPickerProps, 'value' | 'effort' | 'onPick'> & { provider: Provider }) {
  const [query, setQuery] = useState('')
  // The provider pane unmounts on Back. Switching models also discards unconfirmed effort.
  const [draft, setDraft] = useState({ key: value, effort })
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const keyOf = (model: string) => modelKey({ provider: provider.id, model })
  const enabled = provider.models.filter((model) => model.on)
  const selected = enabled.find((model) => keyOf(model.id) === draft.key)
  const results = enabled.filter((model) => matches({ model, query }))
  const changed = selected && (draft.key !== value || draft.effort !== effort)
  const name = providerInfo(provider.id).short
  useLayoutEffect(() => {
    const rows = list.current
    const picked = rows?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (rows) rows.scrollTop = !query && picked ? Math.max(0, picked.offsetTop - rows.clientHeight / 2) : 0
  }, [query])
  return <>
    <h3 className="mx-4 my-2 flex shrink-0 items-center gap-2.5 text-[21px] font-semibold tracking-tight [overflow-wrap:anywhere]">
      <Glyph name={provider.id === 'codex' ? 'openai' : provider.id} size={23} />{name}{provider.kind === 'subscription' && ' plan'}
    </h3>
    {enabled.length > 8 && <div className="relative mx-4 my-2 flex shrink-0 items-center">
      <I icon={Search01Icon} className="pointer-events-none absolute left-3 z-10 size-5 text-mute" />
      <Input ref={search} type="search" autoComplete="off" placeholder="Search models" aria-label="Search models" value={query} onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() } }}
        className="h-11 rounded-lg border border-transparent bg-soft pl-10 focus:border-ink phone:text-[16px]" />
    </div>}
    <div ref={list} role="group" aria-label="Models" className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-3">
      {results.map((model) => {
        const key = keyOf(model.id)
        const picked = draft.key === key
        const side = provider.kind === 'key' && prices(model)
        return <button key={key} type="button" aria-pressed={picked} className={cn(ROW, picked && 'rounded-lg border-transparent font-semibold text-ink')}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true })
            if (!picked) setDraft({ key, effort })
          }}>
          {(provider.kind === 'key' || provider.id === 'antigravity') && <Glyph name={glyphOf({ provider: provider.id, model: model.id })} size={18} />}
          <span className="min-w-0 flex-1">{model.name}{side && <span className="block text-[14px] font-normal text-mute">{side}</span>}</span>
          <span className="size-6 shrink-0">{picked && <Check />}</span>
        </button>
      })}
      {!results.length && <p role="status" className="mx-3 text-mute">No model matches</p>}
    </div>
    {selected && draft.effort && <button type="button" data-compact-effort className="hidden h-12 shrink-0 items-center justify-between border-0 border-t border-hair bg-card px-4 text-[15px]" onClick={() => search.current?.blur()}>
      Reasoning effort<span className="flex items-center gap-1 font-medium text-action">{EFFORT_NAMES[draft.effort]}<I icon={ArrowRight01Icon} /></span>
    </button>}
    {selected && (effort || changed) && <footer className="shrink-0 border-t border-hair px-4 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-[15px] font-medium">{changed || query ? selected.name : 'Reasoning effort'}</span>
        {changed && <Button round onClick={() => onPick(draft.key, draft.effort)}>Done</Button>}
      </div>
      {draft.effort && <ToggleGroup variant="segmented" aria-label={`Reasoning effort for ${selected.name}`} className="mt-1.5 flex w-full rounded-xl" value={draft.effort} onPick={(next) => setDraft({ ...draft, effort: next as Effort })}>
        {EFFORTS.map((each) => <ToggleGroupItem key={each} type="button" value={each} className="h-11 min-w-0 flex-1 justify-center rounded-[10px] px-0 focus-visible:bg-picked data-pressed:text-action phone:text-[14px]">{EFFORT_NAMES[each]}</ToggleGroupItem>)}
      </ToggleGroup>}
    </footer>}
  </>
}
