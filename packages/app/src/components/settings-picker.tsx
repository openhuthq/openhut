import { useState, type ReactNode } from 'react'
import { ArrowDown01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { I } from '@/components/ui/icon'
import { PhoneHeader } from '@/components/push-list'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuTrigger, Choice, MenuCard } from '@/components/ui/dropdown-menu'
import { PHONE, useMedia } from '@/lib/media'
import { ListRow } from '@/components/rows'

type Option = { id: string; name: string; icon: ReactNode; selected: boolean; disabled?: boolean; pick: () => void }

export function SettingsPicker({ label, value, icon, disabled, multiple, options, feedback }: {
  label: string; value: string; icon?: ReactNode; disabled?: boolean; multiple?: boolean; options: Option[]; feedback?: ReactNode
}) {
  const phone = useMedia(PHONE)
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const name = `${label}, ${value}`
  const style = multiple ? 'w-full max-w-[420px]' : 'w-[260px] min-w-0 max-w-full phone:w-full'
  const content = <>
    {icon}<span className="min-w-0 flex-1 truncate">{value}</span>
    <I icon={ArrowDown01Icon} className="text-mute group-aria-expanded/button:rotate-180" />
  </>
  if (phone) return <>
    <Button variant="field" className={style} aria-label={name} aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={() => setOpen(true)}>{content}</Button>
    {open && <Dialog size="full" label={label} onClose={close} className="flex-col bg-canvas">
      <PhoneHeader label={label} title={label} onClose={close} />
      <div className="flex min-h-0 flex-col overflow-y-auto px-4">
        {feedback}
        {options.map((option) => <ListRow key={option.id} disabled={option.disabled} onClick={() => { option.pick(); if (!multiple) close() }}>
          {option.icon}<span className="truncate">{option.name}</span>
          {option.selected && <I icon={Tick02Icon} className="ml-auto size-5 text-action" />}
        </ListRow>)}
      </div>
    </Dialog>}
    {!open && feedback}
  </>
  return <>
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger aria-label={name} disabled={disabled} render={<Button variant="field" className={style} />}>{content}</DropdownMenuTrigger>
      <MenuCard label={label}>{feedback}{options.map((option) => multiple
        ? <DropdownMenuCheckboxItem key={option.id} closeOnClick={false} checked={option.selected} disabled={option.disabled} onCheckedChange={option.pick}>
          {option.icon}<span className="min-w-0 truncate">{option.name}</span>
        </DropdownMenuCheckboxItem>
        : <Choice key={option.id} name={option.name} icon={option.icon} selected={option.selected} disabled={option.disabled} onClick={option.pick} />)}
      </MenuCard>
    </DropdownMenu>
    {!open && feedback}
  </>
}
