import { useId, useState } from 'react'
import { OfficeIcon, SquareLock02Icon, UserMultipleIcon } from '@hugeicons/core-free-icons'
import { canUse, type Agent } from '@openhut/common/agents/agent.ts'
import { PersonFace } from '@/components/custom/person-face'
import { I } from '@/components/kit'
import { TooltipContent, TooltipRoot, TooltipTrigger } from '@/components/ui/tooltip'
import { useOwner, usePeople } from '@/lib/queries/people'
import { cn } from '@/lib/utils'
import { accessOf } from './sidebar-order'

export const accessIcons = { Private: SquareLock02Icon, 'Specific people': UserMultipleIcon, 'Whole team': OfficeIcon }

export function SidebarAccess({ agent, tile = false }: { agent: Agent; tile?: boolean }) {
  const access = accessOf(agent)
  const tooltipId = useId()
  const [open, setOpen] = useState(false)
  return <TooltipRoot open={open} onOpenChange={setOpen}>
    <TooltipTrigger aria-label={`${agent.name} · ${access}`} aria-describedby={open ? tooltipId : undefined} delay={250} closeOnClick={false} onClick={() => setOpen(true)}
      className={cn('relative grid shrink-0 place-items-center rounded-md border-0 bg-transparent p-0 text-mute-2 opacity-0 hover:text-ink group-hover/agent:opacity-100 group-focus-within/agent:opacity-100 data-popup-open:opacity-100 pointer-coarse:hidden', tile ? 'size-5' : 'mr-1.5 size-6')}>
      <I icon={accessIcons[access]} size={12} />
    </TooltipTrigger>
    <TooltipContent id={tooltipId} role="tooltip" side="right" sideOffset={8} className="w-[200px] flex-col items-stretch gap-1 rounded-lg border border-hair bg-card px-2.5 py-2 text-ink">
      <span className="font-medium">{access}</span>
      <AccessDetails agent={agent} />
    </TooltipContent>
  </TooltipRoot>
}

export function AccessDetails({ agent }: { agent: Agent }) {
  const me = useOwner()
  const people = usePeople()
  const owner = agent.owner ?? agent.ownerId
  const permissions = { ...agent, owner }
  const members = (people.data ?? []).filter((person) => person.role !== 'member' || canUse(permissions, person.email))
    .sort((a, b) => Number(b.email === owner) - Number(a.email === owner))
  return <div className="max-h-[min(168px,35dvh)] overflow-y-auto overscroll-contain">
    {people.isPending && 'Loading…'}
    {people.isError && 'Couldn’t load team members.'}
    {members.map((person) => {
      const name = person.name || person.email
      const role = person.role === 'member' ? 'Can chat' : 'Admin'
      return <div key={person.id} className="flex h-6 items-center gap-1.5">
        <PersonFace name={name} email={person.email} size={18} title="" />
        <span className="min-w-0 truncate" title={person.email}>{person.email === me ? 'You' : name}</span>
        <span className="ml-auto shrink-0 text-mute">{person.email === owner ? 'Owner' : role}</span>
      </div>
    })}
  </div>
}
