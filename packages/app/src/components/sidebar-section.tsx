import type { ReactNode } from 'react'
import { MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { HOVER, I } from '@/components/kit'
import { SIDEBAR } from '@/components/sidebar-scale'
import { cn } from '@/lib/utils'

export function SidebarSection({ title, add, menu, className }: { title: string; add: ReactNode; menu?: ReactNode; className?: string }) {
  return <h3 className={cn('m-0', SIDEBAR.section, className)}>
    {title}
    <span className="flex items-center gap-0.5 phone:-mr-2.5 phone:gap-0">
      {add}
      {menu && <DropdownMenu>
        <DropdownMenuTrigger aria-label={`${title} options`} title="More" className={cn(SIDEBAR.sectionButton, HOVER, 'border-0 bg-transparent p-0 data-popup-open:bg-picked phone:data-popup-open:bg-transparent')}><I icon={MoreHorizontalIcon} size={16} /></DropdownMenuTrigger>
        <DropdownMenuContent align="end" anchored>{menu}</DropdownMenuContent>
      </DropdownMenu>}
    </span>
  </h3>
}
