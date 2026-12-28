import { Add01Icon, Delete02Icon, HelpCircleIcon, Settings02Icon, UnfoldMoreIcon, ViewIcon } from '@hugeicons/core-free-icons'
import type { Permission, ToolGroup } from '@openhut/common/connections/connection.ts'
import { DropdownMenu, DropdownMenuTrigger, Choice, MenuCard } from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { PHONE, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'

const PERMISSIONS: { value: Permission; label: string; state: string; dot: string }[] = [
  { value: 'allow', label: 'Allow', state: 'Allow', dot: 'bg-hue-green' },
  { value: 'ask', label: 'Ask first', state: 'Ask first', dot: 'bg-hue-amber' },
]

const choiceOf = (permission: Permission) => PERMISSIONS.find((each) => each.value === permission) ?? PERMISSIONS[1]

const stateOf = (permission: Permission) => choiceOf(permission).state

export const GROUPS: Record<ToolGroup, { label: string; line: string; icon: typeof ViewIcon; hue: string }> = {
  read: { label: 'Look things up', line: 'Reads without changing anything', icon: ViewIcon, hue: 'text-hue-blue' },
  create: { label: 'Add new things', line: 'Creates something new', icon: Add01Icon, hue: 'text-hue-violet' },
  update: { label: 'Change things', line: 'Edits what is already there', icon: Settings02Icon, hue: 'text-hue-amber' },
  delete: { label: 'Delete or overwrite', line: 'Can\'t be undone', icon: Delete02Icon, hue: 'text-hue-red' },
  other: { label: 'Other actions', line: 'The service doesn\'t say what these do', icon: HelpCircleIcon, hue: 'text-mute' },
}

export function GroupIcon({ group }: { group: ToolGroup }) {
  return <I icon={GROUPS[group].icon} size={16} className={GROUPS[group].hue} />
}

function Dot({ permission }: { permission: Permission }) {
  return <i className={cn('size-1.5 shrink-0 rounded-full', choiceOf(permission).dot)} />
}

function PermissionState({ permission }: { permission: Permission }) {
  return <span className="inline-flex shrink-0 items-center gap-1.5 text-caption text-ink"><Dot permission={permission} />{stateOf(permission)}</span>
}

export function PermissionPicker({ value, label, choices = PERMISSIONS.map((each) => each.value), disabled, compact, onPick }: { value: Permission | undefined; label: string; choices?: Permission[]; disabled?: boolean; compact?: boolean; onPick: (permission: Permission) => void }) {
  const plain = useMedia(PHONE) || compact
  if (disabled) return value ? <PermissionState permission={value} /> : null
  return <DropdownMenu>
    <DropdownMenuTrigger aria-label={label} render={<Button variant={plain ? 'ghost' : 'field'} size={plain ? 'sm' : 'default'} className="w-32 justify-between" />}>
      {value ? <><Dot permission={value} /><span className="min-w-0 flex-1 truncate text-left">{stateOf(value)}</span></> : <span className="min-w-0 flex-1 truncate text-left text-mute">Mixed</span>}<I icon={UnfoldMoreIcon} size={12} className="text-mute" />
    </DropdownMenuTrigger>
    <MenuCard label={label}>{PERMISSIONS.filter((each) => choices.includes(each.value)).map((each) => <Choice key={each.value} icon={<Dot permission={each.value} />} name={each.state} selected={value === each.value} onClick={() => onPick(each.value)} />)}</MenuCard>
  </DropdownMenu>
}
