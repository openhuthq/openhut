import { UnfoldMoreIcon, UserMultipleIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuSeparator, DropdownMenuTrigger, MenuCard } from '@/components/ui/dropdown-menu'
import { I } from '@/components/ui/icon'
import { usePeople } from '@/db/people'
import { cn } from '@/lib/utils'
import { PersonFace } from '@/components/person-face'

export type Access = { shared: boolean; people: string[] }

const SHOWN = 3

type Member = { email: string; name: string }

export function AccessPicker({ owner, value, onChange, disabled = false }: { owner: string; value: Access; onChange: (access: Access) => void; disabled?: boolean }) {
  const team: Member[] = (usePeople().data ?? []).map((person) => ({ email: person.email, name: person.name || person.email }))
  const named = (email: string): Member => team.find((member) => member.email === email) ?? { email, name: email }
  const members = [named(owner), ...team.filter((member) => member.email !== owner)]
  const having = value.shared ? members : [named(owner), ...value.people.filter((email) => email !== owner).map(named)]
  const some = having.length > 1 ? 'Specific people' : 'Private'
  const label = value.shared ? 'Whole team' : some
  const toggle = (email: string, on: boolean) => onChange({ shared: false, people: on ? [...value.people, email] : value.people.filter((each) => each !== email) })
  return <DropdownMenu>
    <DropdownMenuTrigger render={<Button variant="field" className="w-[260px] min-w-0 max-w-full" />} disabled={disabled} aria-label={`Who can use it: ${label}`}>
      <Stack members={having} />
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      <I icon={UnfoldMoreIcon} size={12} className="text-mute" />
    </DropdownMenuTrigger>
    <MenuCard label="Who can use it">
      <DropdownMenuCheckboxItem disabled={disabled} closeOnClick={false} checked={value.shared} onCheckedChange={(shared) => onChange({ ...value, shared })}>
        <I icon={UserMultipleIcon} />
        <span className="min-w-0 truncate">Whole team</span>
      </DropdownMenuCheckboxItem>
      <DropdownMenuSeparator />
      {members.map((member) => <DropdownMenuCheckboxItem key={member.email} closeOnClick={false} disabled={disabled || value.shared || member.email === owner} checked={value.shared || member.email === owner || value.people.includes(member.email)}
          onCheckedChange={(on) => toggle(member.email, on)}>
          <PersonFace name={member.name} email={member.email} size={20} />
          <span className="min-w-0 truncate">{member.name}</span>
          {member.email === owner && <span className="shrink-0 text-xs text-mute">Owner</span>}
        </DropdownMenuCheckboxItem>)}
    </MenuCard>
  </DropdownMenu>
}

function Stack({ members }: { members: Member[] }) {
  const more = members.length - SHOWN
  return <span className="flex shrink-0 items-center phone:hidden">
    {members.slice(0, SHOWN).map((member, index) => <PersonFace key={member.email} name={member.name} email={member.email} size={16} className={cn('ring-1 ring-card', index > 0 && '-ml-1')} />)}
    {more > 0 && <span className="-ml-1 grid h-4 min-w-4 place-items-center rounded-full bg-mid px-1 text-xs font-medium text-ink ring-1 ring-card">+{more}</span>}
  </span>
}
