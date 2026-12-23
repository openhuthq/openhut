import { useState, type ReactNode, type RefObject } from 'react'
import { Search01Icon, UnfoldMoreIcon } from '@hugeicons/core-free-icons'
import { EFFORTS, EFFORT_NAMES, PROVIDERS, modelKey, providerInfo, reasons, type Effort, type Provider, type ProviderId, type ProviderModel } from '@openhut/common/models/provider.ts'
import { PHONE, useMedia } from '@/lib/media'
import { PhoneModelPicker } from '@/components/phone-model-picker'
import { Slider } from '@/components/ui/slider'
import { DropdownMenu, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, MenuCheck, Choice, MenuCard } from '@/components/ui/dropdown-menu'
import { Glyph } from '@/components/glyph'
import { Button } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { find, glyphOf, labOf, prices } from '@/lib/models'
import { cn } from '@/lib/utils'

const SEARCH_FROM = 8

export type PickerNone = { name: string; note: string; icon: ReactNode }

export type ModelPickerProps = {
  ref?: RefObject<HTMLButtonElement | null>
  providers: Provider[] | undefined
  only?: ProviderId
  except?: ProviderId
  value: string | null
  onPick: (key: string | null, effort?: Effort) => void
  onSetUp?: (id: ProviderId) => void
  effort?: Effort
  onEffort?: (effort: Effort) => void
  phoneTitle?: string
  label: string
  none?: PickerNone
  row?: boolean
  disabled?: boolean
  variant?: 'field' | 'soft'
  className?: string
  children?: ReactNode
}

export function ModelPicker(props: ModelPickerProps) {
  const { providers, only, except, value, onPick, onSetUp, effort, onEffort, label, none, row, disabled, className, children } = props
  const content = children ?? <ModelValue providers={providers} value={value} none={none} effort={onEffort && effort} />
  if (useMedia(PHONE)) return <PhoneModelPicker {...props}>{content}</PhoneModelPicker>
  return <DropdownMenu>
    <DropdownMenuTrigger ref={props.ref} render={<Button variant={props.variant === 'field' ? 'field' : 'secondary'} size={props.variant === 'field' ? 'default' : 'sm'} className={className ?? (props.variant === 'field' ? 'w-[260px] min-w-0 max-w-full' : 'w-[200px] min-w-0 max-w-full justify-between')} />} disabled={disabled} aria-label={`${label}: ${find({ providers, key: value }).model?.name ?? value ?? none?.name ?? 'None'}`}>
      {content}
    </DropdownMenuTrigger>
    <MenuCard label={label} row={row} className={cn('flex max-h-[min(var(--available-height),480px)] w-auto max-w-none min-w-0 overflow-hidden p-0', !only && 'min-h-[min(var(--available-height),360px)]')}>
      <Panes providers={providers} only={only} except={except} value={value} onPick={onPick} onSetUp={onSetUp} effort={effort} onEffort={onEffort} none={none} />
    </MenuCard>
  </DropdownMenu>
}

function Panes({ providers, only, except, value, onPick, onSetUp, effort, onEffort, none }: {
  providers: Provider[] | undefined
  only?: ProviderId
  except?: ProviderId
  value: string | null
  onPick: (key: string | null) => void
  onSetUp?: (id: ProviderId) => void
  effort?: Effort
  onEffort?: (effort: Effort) => void
  none?: PickerNone
}) {
  const offered = PROVIDERS.filter((info) => (!only || info.id === only) && info.id !== except)
  const connected = offered.flatMap((info) => providers?.find((each) => each.id === info.id && each.connected) ?? [])
  const current = find({ providers, key: value }).split?.provider
  const [shown, setShown] = useState<ProviderId | undefined>(connected.some((each) => each.id === current) ? current : undefined)
  const open = connected.find((each) => each.id === shown) ?? (only ? connected[0] : undefined)
  const showing = open ?? connected[0]
  const groups = GROUPS.map((group) => ({ ...group, members: offered.filter((info) => info.kind === group.kind) })).filter((group) => group.members.length > 0)
  const reasoning = effort && onEffort && reasons(current) && <Reasoning effort={effort} onEffort={onEffort} />
  const row = (provider: Provider) => <ProviderRow key={provider.id} provider={provider} value={value} on={showing?.id === provider.id} onShow={() => setShown(provider.id)} />
  return <>
    {!only && <div className="w-[236px] shrink-0 overflow-y-auto overscroll-contain p-1">
      {none && <Choice icon={none.icon} name={none.name} selected={value === null} onClick={() => onPick(null)} />}
      {groups.map((group, index) => <div key={group.kind}>
        {(index > 0 || none) && <DropdownMenuSeparator />}
        {groups.length > 1 && <DropdownMenuLabel>{group.label}</DropdownMenuLabel>}
        {group.members.map((info) => {
          const provider = connected.find((each) => each.id === info.id)
          if (provider) return row(provider)
          return <Choice key={info.id} icon={<Glyph name={info.id} size={16} />} name={info.id === 'compatible' ? 'Other' : info.short} detail={providers && (onSetUp ? 'Connect' : 'Not set up')} disabled={!providers || !onSetUp} onClick={() => onSetUp?.(info.id)} />
        })}
      </div>)}
      {providers && !showing && reasoning}
    </div>}
    {!only && (showing || !providers) && <div aria-hidden className="w-px shrink-0 bg-hair" />}
    {(showing || !providers) && <div className={cn('relative w-[280px] min-w-0', only ? 'flex' : 'shrink-0')}><div className={cn('flex min-w-0 flex-1 flex-col p-1', !only && 'absolute inset-0')}>
      {showing && <Models key={showing.id} provider={showing} value={value} onPick={onPick} />}
      {showing && reasoning}
    </div></div>}
  </>
}
function Reasoning({ effort, onEffort }: { effort: Effort; onEffort: (effort: Effort) => void }) {
  return <div className="mt-1 shrink-0 border-t border-hair px-2 pt-2.5 pb-1.5" onKeyDown={(event) => { if (event.key !== 'Escape' && event.key !== 'Tab') event.stopPropagation() }}>
    <div className="flex items-center justify-between text-caption"><span className="text-mute">Reasoning</span><span className="text-ink">{EFFORT_NAMES[effort]}</span></div>
    <Slider label="Reasoning" className="mt-1.5" min={0} max={EFFORTS.length - 1} step={1} value={EFFORTS.indexOf(effort)} onValueChange={(index) => onEffort(EFFORTS[index as number])} />
    <div className="mt-0.5 flex justify-between text-[11px] text-mute">{EFFORTS.map((each) => <span key={each}>{EFFORT_NAMES[each]}</span>)}</div>
  </div>
}

const GROUPS = [{ kind: 'subscription', label: 'Subscriptions' }, { kind: 'key', label: 'API keys' }] as const

function ProviderRow({ provider, value, on, onShow }: { provider: Provider; value: string | null; on: boolean; onShow: () => void }) {
  const picked = provider.models.find((model) => model.on && modelKey({ provider: provider.id, model: model.id }) === value)
  return <DropdownMenuItem closeOnClick={false} className={cn('gap-2', on && 'bg-tint')} onClick={onShow} onPointerEnter={(event) => { if (event.pointerType === 'mouse') onShow() }}>
    <Glyph name={provider.id} size={16} />
    <span className="min-w-0 flex-1 truncate">{providerInfo(provider.id).short}</span>
    {picked && <span className="min-w-0 truncate text-xs text-mute">{picked.name}</span>}
  </DropdownMenuItem>
}

function Models({ provider, value, onPick }: { provider: Provider; value: string | null; onPick: (key: string) => void }) {
  const [query, setQuery] = useState('')
  const all = provider.models.filter((model) => model.on)
  const models = all.filter((model) => `${model.name} ${model.id}`.toLowerCase().includes(query.trim().toLowerCase()))
  const labs = [...new Set(models.map(labOf))].map((lab) => models.filter((model) => labOf(model) === lab))
  const keyOf = (model: string) => modelKey({ provider: provider.id, model })
  return <>
    <DropdownMenuLabel>{provider.kind === 'subscription' ? `${providerInfo(provider.id).short} plan` : providerInfo(provider.id).short}</DropdownMenuLabel>
    {all.length > SEARCH_FROM && <div className="relative mx-0.5 mb-1 shrink-0">
      <I icon={Search01Icon} className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-mute" />
      <input type="search" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder={`Search ${provider.name} models`} aria-label="Search models" value={query} onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => { if (event.key !== 'Escape' && event.key !== 'Tab') event.stopPropagation() }} className="h-8 w-full rounded-md border-0 bg-soft pr-2 pl-8 text-sm outline-none" />
    </div>}
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {labs.map((group, index) => <div key={labOf(group[0])} className={cn(index > 0 && 'mt-1 border-t border-hair pt-1')}>
        {group.map((model) => <ModelRow key={model.id} provider={provider} model={model} selected={keyOf(model.id) === value} onClick={() => onPick(keyOf(model.id))} />)}
      </div>)}
      {models.length === 0 && <p className="px-2 py-1.5 text-sm text-mute">No model matches</p>}
    </div>
  </>
}

function ModelRow({ provider, model, selected, onClick }: { provider: Provider; model: ProviderModel; selected: boolean; onClick: () => void }) {
  const side = provider.kind === 'key' && prices(model)
  return <DropdownMenuItem label={`${model.name} ${model.id}`} title={model.id} onClick={onClick}>
    <Glyph name={glyphOf({ provider: provider.id, model: model.id })} size={16} />
    <span className="min-w-0 flex-1 truncate">{model.name}</span>
    {side && <span className="shrink-0 text-xs text-mute tabular-nums" title="$ per million tokens, in / out">{side}</span>}
    <MenuCheck on={selected} />
  </DropdownMenuItem>
}

export function ModelValue({ providers, value, none, known, effort }: { providers: Provider[] | undefined; value: string | null; none?: PickerNone; known?: string | null; effort?: Effort }) {
  const { split, model } = find({ providers, key: value })
  if (!split) return <>
    <span className="grid w-3.5 shrink-0 place-items-center">{none?.icon}</span>
    <span className="min-w-0 flex-1 truncate text-left font-normal text-mute">{none?.name ?? 'Choose a model'}</span>
    <I icon={UnfoldMoreIcon} size={12} className="text-mute" />
  </>
  return <>
    <span className="grid w-3.5 shrink-0 place-items-center"><Glyph name={glyphOf(split)} size={14} /></span>
    <span className="min-w-0 flex-1 truncate text-left phone:whitespace-normal phone:[overflow-wrap:anywhere]">{model?.name ?? known ?? split.model} <span className="text-mute phone:block phone:text-[14px]"><span className="phone:hidden">· </span>{providerInfo(split.provider).short}{effort && reasons(split.provider) && ` · ${EFFORT_NAMES[effort]}`}</span></span>
    <I icon={UnfoldMoreIcon} size={12} className="text-mute" />
  </>
}
