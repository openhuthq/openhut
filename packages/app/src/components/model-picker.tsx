import type { ReactNode } from 'react'
import { ArrowRight01Icon, Search01Icon, UnfoldMoreIcon } from '@hugeicons/core-free-icons'
import { EFFORTS, EFFORT_NAMES, PROVIDERS, modelKey, providerInfo, reasons, type Effort, type Provider, type ProviderId, type ProviderModel } from '@openhut/common/models/provider.ts'
import { Slider } from '@/components/ui/slider'
import { DropdownMenu, DropdownMenuContent, DropdownMenuEmpty, DropdownMenuFilter, DropdownMenuInput, DropdownMenuItem, DropdownMenuLabel, DropdownMenuList, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuTrigger, MenuCheck } from '@/components/ui/dropdown-menu'
import { Glyph } from '@/components/glyph'
import { Choice, I, MenuCard, SOFT_TRIGGER } from '@/components/kit'
import { find, glyphOf, labOf, prices, sourceOf } from '@/lib/models'
import { useCloudUrl } from '@/lib/queries/setup'
import { cn } from '@/lib/utils'

const SEARCH_FROM = 8

export type PickerNone = { name: string; note: string; icon: ReactNode }

export function ModelPicker({ providers, only, except, value, onPick, onSetUp, effort, onEffort, label, none, row, disabled, className, children }: {
  providers: Provider[] | undefined
  only?: ProviderId
  except?: ProviderId
  value: string | null
  onPick: (key: string | null) => void
  onSetUp?: (id: ProviderId) => void
  effort?: Effort
  onEffort?: (effort: Effort) => void
  label: string
  none?: PickerNone
  row?: boolean
  disabled?: boolean
  className?: string
  children?: ReactNode
}) {
  const offered = PROVIDERS.filter((info) => (!only || info.id === only) && info.id !== except)
  const connectedOf = (id: ProviderId) => providers?.find((each) => each.id === id && each.connected)
  const credits = connectedOf('credits')
  const groups = GROUPS.map((group) => ({ ...group, members: offered.filter((info) => info.kind === group.kind && info.id !== 'credits') })).filter((group) => group.members.length > 0)
  return <DropdownMenu>
    <DropdownMenuTrigger className={className ?? SOFT_TRIGGER} disabled={disabled} aria-label={`${label}: ${find({ providers, key: value }).model?.name ?? value ?? none?.name ?? 'None'}`}>
      {children ?? <ModelValue providers={providers} value={value} none={none} effort={onEffort && effort} />}
    </DropdownMenuTrigger>
    <MenuCard label={label} row={row} className="w-[min(var(--available-width),320px)] max-w-none">
      {none && <Choice icon={none.icon} name={none.name} selected={value === null} onClick={() => onPick(null)} />}
      {credits && !only && <ProviderMenu provider={credits} value={value} onPick={onPick} />}
      {groups.map((group, index) => <div key={group.kind}>
        {(index > 0 || none || (credits && !only)) && <DropdownMenuSeparator />}
        {groups.length > 1 && <DropdownMenuLabel>{group.label}</DropdownMenuLabel>}
        {group.members.map((info) => {
          const provider = connectedOf(info.id)
          if (provider) return <ProviderMenu key={info.id} provider={provider} value={value} onPick={onPick} />
          return <Choice key={info.id} icon={<Glyph name={info.id} size={16} />} name={info.id === 'compatible' ? 'Other' : info.short} detail={onSetUp ? 'Connect' : 'Not set up'} disabled={!onSetUp} onClick={() => onSetUp?.(info.id)} />
        })}
      </div>)}
      {effort && onEffort && reasons(find({ providers, key: value }).split?.provider) && <Reasoning effort={effort} onEffort={onEffort} />}
    </MenuCard>
  </DropdownMenu>
}

function Reasoning({ effort, onEffort }: { effort: Effort; onEffort: (effort: Effort) => void }) {
  return <div className="mt-1 border-t border-hair px-2 pt-2.5 pb-1.5" onKeyDown={(event) => { if (event.key !== 'Escape' && event.key !== 'Tab') event.stopPropagation() }}>
    <div className="flex items-center justify-between text-[13px]"><span className="text-mute">Reasoning</span><span className="text-ink">{EFFORT_NAMES[effort]}</span></div>
    <Slider label="Reasoning" className="mt-1.5" min={0} max={EFFORTS.length - 1} step={1} value={EFFORTS.indexOf(effort)} onValueChange={(index) => onEffort(EFFORTS[index as number])} />
    <div className="mt-0.5 flex justify-between text-[11px] text-mute">{EFFORTS.map((each) => <span key={each}>{EFFORT_NAMES[each]}</span>)}</div>
  </div>
}

const GROUPS = [{ kind: 'subscription', label: 'Subscriptions' }, { kind: 'key', label: 'API keys' }] as const

function ProviderMenu({ provider, value, onPick }: { provider: Provider; value: string | null; onPick: (key: string) => void }) {
  const models = provider.models.filter((model) => model.on)
  const labs = [...new Set(models.map(labOf))].map((lab) => models.filter((model) => labOf(model) === lab))
  const keyOf = (model: string) => modelKey({ provider: provider.id, model })
  const picked = models.find((model) => keyOf(model.id) === value)
  return <DropdownMenuFilter>
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <Glyph name={provider.id} size={16} />
        <span className="min-w-0 flex-1 truncate">{providerInfo(provider.id).short}</span>
        {picked && <span className="min-w-0 truncate text-xs text-mute">{picked.name}</span>}
        <I icon={ArrowRight01Icon} />
      </DropdownMenuSubTrigger>
      <DropdownMenuContent side="right" align="start" sideOffset={6} className="flex max-h-(--available-height) w-[min(var(--available-width),320px)] flex-col overflow-hidden">
        {models.length > SEARCH_FROM && <div className="relative mx-0.5 mt-0.5 mb-1 shrink-0">
          <I icon={Search01Icon} className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-mute" />
          <DropdownMenuInput type="search" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder={`Search ${provider.name} models`} aria-label="Search models" className="h-8 w-full rounded-md border-0 bg-soft pr-2 pl-8 text-sm outline-none" />
        </div>}
        <DropdownMenuList className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {labs.map((group, index) => <div key={labOf(group[0])} className={cn(index > 0 && 'mt-1 border-t border-hair pt-1')}>
            {group.map((model) => <ModelRow key={model.id} provider={provider} model={model} selected={keyOf(model.id) === value} onClick={() => onPick(keyOf(model.id))} />)}
          </div>)}
        </DropdownMenuList>
        <DropdownMenuEmpty className="px-2 py-1.5 text-sm text-mute">No model matches</DropdownMenuEmpty>
      </DropdownMenuContent>
    </DropdownMenuSub>
  </DropdownMenuFilter>
}

function ModelRow({ provider, model, selected, onClick }: { provider: Provider; model: ProviderModel; selected: boolean; onClick: () => void }) {
  const cloud = !!useCloudUrl()
  const side = provider.kind === 'key' && !(cloud && provider.id === 'openrouter') ? prices(model) : sourceOf({ provider, model, cloud })
  return <DropdownMenuItem label={`${model.name} ${model.id}`} title={model.id} onClick={onClick}>
    <Glyph name={glyphOf({ provider: provider.id, model: model.id })} size={16} />
    <span className="min-w-0 flex-1 truncate">{model.name}</span>
    {side && <span className="shrink-0 text-xs text-mute tabular-nums" title={side === prices(model) ? '$ per million tokens, in / out' : undefined}>{side}</span>}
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
    <span className="min-w-0 flex-1 truncate text-left">{model?.name ?? known ?? split.model} <span className="text-mute">· {providerInfo(split.provider).short}{effort && reasons(split.provider) && ` · ${EFFORT_NAMES[effort]}`}</span></span>
    <I icon={UnfoldMoreIcon} size={12} className="text-mute" />
  </>
}
