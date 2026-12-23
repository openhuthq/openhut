import { useMemo, type ReactNode } from 'react'
import { Combobox as ComboboxPrimitive } from '@base-ui/react/combobox'
import type { Conversation } from '@openhut/common/channels/channel.ts'
import { Combobox, ComboboxChip, ComboboxChips, ComboboxChipsInput, ComboboxContent, ComboboxEmpty, ComboboxItem, ComboboxItemIndicator, ComboboxList } from '@/components/ui/combobox'
import { SETUP_ICONS } from '@/components/icons'
import { PHONE, useMedia } from '@/lib/media'
import { MENU_TICK } from '@/components/ui/dropdown-menu'

const GLYPHS = { public: SETUP_ICONS.hash, private: SETUP_ICONS.lock, group: SETUP_ICONS.users }

function channelWords(text: string) {
  return text.trim().replace(/^#/, '').replace(/[-_\s]+/g, ' ')
}

export function ChannelPicker({ label, conversations, loading, value, onChange, onOpenChange, disabled, note, blocked }: {
  label: string
  conversations: Conversation[]
  loading: boolean
  value: string[]
  onChange: (next: string[]) => void
  onOpenChange?: (open: boolean) => void
  disabled?: boolean
  note?: (each: Conversation) => ReactNode
  blocked?: (each: Conversation) => string | undefined
}) {
  const phone = useMedia(PHONE)
  const { contains } = ComboboxPrimitive.useFilter({ multiple: true })
  const items = useMemo(() => ComboboxPrimitive.createItems(conversations, { getValue: (each) => each.id, getLabel: (each) => each.name }), [conversations])
  const known = new Map(conversations.map((each) => [each.id, each]))
  return <Combobox multiple items={items} value={value} disabled={disabled} onValueChange={(next: string[]) => onChange(next)} onOpenChange={onOpenChange}
    filter={(each, query) => contains(channelWords(each.name), channelWords(query))}>
    <ComboboxChips aria-label={value.length ? 'Channels' : undefined}>
      {value.map((id) => <ComboboxChip key={id} aria-label={known.get(id)?.name ?? id} removeLabel={`Remove ${known.get(id)?.name ?? id}`}>
        {GLYPHS[known.get(id)?.type ?? 'public']}<span className="truncate">{known.get(id)?.name ?? '…'}</span>
      </ComboboxChip>)}
      <ComboboxChipsInput placeholder={value.length ? 'Add a channel' : 'Pick channels'} aria-label={label} />
    </ComboboxChips>
    <ComboboxContent side={phone ? 'top' : 'bottom'} className="phone:max-h-[min(var(--available-height),8rem)]">
      <ComboboxEmpty>{loading
        ? <div role="status" aria-label="Loading channels">{[40, 55, 35, 60, 45].map((width) => <div key={width} className="flex h-8 items-center gap-2 px-2 phone:h-11"><span className="size-4 rounded bg-soft" /><span className="h-3 rounded bg-soft" style={{ width: `${width}%` }} /></div>)}</div>
        : <div className="px-2 py-1.5 text-mute">No channel by that name</div>}</ComboboxEmpty>
      <ComboboxList>{(each: Conversation) => {
        const hint = blocked?.(each)
        return <ComboboxItem key={each.id} value={each.id} disabled={!!hint}>
          {GLYPHS[each.type]}
          <span className="min-w-0 truncate">{each.name}</span>
          <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs text-mute">{hint ?? note?.(each)}</span>
          <span className="grid size-4 shrink-0 place-items-center"><ComboboxItemIndicator className="flex">{MENU_TICK}</ComboboxItemIndicator></span>
        </ComboboxItem>
      }}</ComboboxList>
    </ComboboxContent>
  </Combobox>
}
