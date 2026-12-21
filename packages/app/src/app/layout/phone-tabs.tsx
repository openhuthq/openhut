import { InboxIcon, KanbanIcon, Message01Icon, Settings02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { Press } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { useInboxCount } from '@/features/inbox'
import { haptic } from '@/lib/haptics'
import { navigate, usePath } from '@/lib/router'
import { scrollTopActive } from '@/lib/scroll-memory'
import { cn } from '@/lib/utils'

type Tab = { id: 'home' | 'inbox' | 'work' | 'settings'; label: string; href: string; icon: IconSvgElement }

const TABS: readonly Tab[] = [
  { id: 'home', label: 'Bots', href: '/', icon: Message01Icon },
  { id: 'inbox', label: 'Inbox', href: '/inbox', icon: InboxIcon },
  { id: 'work', label: 'Work', href: '/work', icon: KanbanIcon },
  { id: 'settings', label: 'Settings', href: '/settings', icon: Settings02Icon },
]

export function PhoneTabs({ active }: { active: 'home' | 'inbox' | 'work' | 'settings' }) {
  const count = useInboxCount()
  const path = usePath()
  const pick = (tab: Tab) => {
    haptic.selection()
    if (tab.id === active && (tab.href === path || (tab.id === 'home' && path === '/'))) return scrollTopActive()
    navigate(tab.href)
  }
  return <nav aria-label="Main navigation" className="hidden shrink-0 items-stretch border-t border-hair bg-canvas phone:flex phone:in-data-keyboard:hidden">
    {TABS.map((tab) => {
      const current = tab.id === active
      const badge = tab.id === 'inbox' && count > 0 ? count : 0
      return <Press key={tab.id} data-tab-item aria-current={current ? 'page' : undefined} onClick={() => pick(tab)}
        className={cn('relative flex min-h-13 flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-medium transition-colors duration-150', current ? 'text-ink' : 'text-mute')}>
        <span className="relative grid size-6 place-items-center">
          <I icon={tab.icon} size={20} />
          {badge > 0 && <span aria-label={`${badge} unread`} className="absolute -top-1 -right-2 grid min-w-4 place-items-center rounded-full bg-fail px-1 text-[10px]/[16px] font-semibold text-white tabular-nums">{badge > 99 ? '99+' : badge}</span>}
        </span>
        <span>{tab.label}</span>
      </Press>
    })}
  </nav>
}
