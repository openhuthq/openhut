import type { IconSvgElement } from '@hugeicons/react'
import { DEVICE_HUE, DEVICE_ICONS } from '../../lib/computers.ts'
import { AiMagicIcon, Analytics01Icon, SecurityCheckIcon, Mic01Icon, Notification01Icon, PlugSocketIcon, Settings02Icon, ShieldUserIcon, UserCircleIcon, UserGroupIcon } from '@hugeicons/core-free-icons'

export type Scope = 'you' | 'org'
export type Tab = { slug: string; name: string; icon: IconSvgElement; hue: string; subtitle: string; scope: Scope; href?: string; external?: boolean }

const YOU: Tab[] = [
  { slug: 'profile', name: 'Profile', icon: UserCircleIcon, hue: 'text-hue-slate', subtitle: 'Your name and how OpenHut looks', scope: 'you' },
  { slug: 'security', name: 'Security', icon: SecurityCheckIcon, hue: 'text-hue-green', subtitle: 'Two-factor authentication for your account', scope: 'you' },
  { slug: 'notifications', name: 'Notifications', icon: Notification01Icon, hue: 'text-hue-blue', subtitle: 'Pushes to your phone when an agent messages you and you haven’t seen it', scope: 'you' },
  { slug: 'phone', name: 'Phone', icon: DEVICE_ICONS.iphone, hue: DEVICE_HUE, subtitle: 'Chat with your agents on your iPhone', scope: 'you' },
]

const ORG: Tab[] = [
  { slug: 'general', name: 'General', icon: Settings02Icon, hue: 'text-hue-slate', subtitle: 'Your team’s name, website and logo', scope: 'org' },
  { slug: 'people', name: 'People', icon: UserGroupIcon, hue: 'text-hue-amber', subtitle: 'Who’s on your team, and invite links', scope: 'org' },
  { slug: 'models', name: 'Models', icon: AiMagicIcon, hue: 'text-hue-violet', subtitle: 'The plans and keys your agents think with', scope: 'org' },
  { slug: 'usage', name: 'Usage', icon: Analytics01Icon, hue: 'text-hue-sky', subtitle: 'All-time compute costs and AI tokens', scope: 'org' },
  { slug: 'voice', name: 'Voice', icon: Mic01Icon, hue: 'text-hue-teal', subtitle: 'Talk to your agents instead of typing', scope: 'org' },
  { slug: 'apps', name: 'Apps', icon: PlugSocketIcon, hue: 'text-hue-red', subtitle: 'What your agents can read and use', scope: 'org', href: '/connections' },
]
const ADMIN: Tab = { slug: 'admin', name: 'Admin', icon: ShieldUserIcon, hue: 'text-hue-green', subtitle: 'Updates and setup for the whole install', scope: 'org' }

const NOT_ON_PHONE = new Set(['phone', 'admin'])

export function tabsFor({ owner = false, phone = false, cloudUrl = null, updates = false, push = false }: { owner?: boolean; phone?: boolean; cloudUrl?: string | null; updates?: boolean; push?: boolean } = {}): Tab[] {
  const admin = owner && (!cloudUrl || updates) && ADMIN
  const you = push ? YOU : YOU.filter(({ slug }) => slug !== 'notifications')
  const tabs = [...you, ...ORG, ...admin ? [admin] : []]
  return phone ? tabs.filter(({ slug }) => !NOT_ON_PHONE.has(slug)) : tabs
}
