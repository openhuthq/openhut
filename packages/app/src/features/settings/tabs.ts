import type { IconSvgElement } from '@hugeicons/react'
import { DEVICE_HUE, DEVICE_ICONS } from '../../lib/computers.ts'
import { AiBrain01Icon, AiMagicIcon, Analytics01Icon, Coins01Icon, McpServerIcon, SecurityCheckIcon, Mic01Icon, Notification01Icon, PlugSocketIcon, Settings02Icon, ShieldUserIcon, UserCircleIcon, UserGroupIcon } from '@hugeicons/core-free-icons'

type Group = 'You' | 'Organization' | 'Bots' | 'Resources'
type Tab = { slug: string; name: string; icon: IconSvgElement; hue: string; subtitle: string; group: Group; href?: string; external?: boolean }

const YOU: Tab[] = [
  { slug: 'profile', name: 'Profile', icon: UserCircleIcon, hue: 'text-hue-slate', subtitle: 'Your name and how OpenHut looks', group: 'You' },
  { slug: 'security', name: 'Security', icon: SecurityCheckIcon, hue: 'text-hue-green', subtitle: 'A second step when you sign in', group: 'You' },
  { slug: 'mcp', name: 'MCP', icon: McpServerIcon, hue: 'text-hue-violet', subtitle: 'Run bots and deploy apps from T3 Code, Claude Code and Codex', group: 'You' },
  { slug: 'notifications', name: 'Notifications', icon: Notification01Icon, hue: 'text-hue-blue', subtitle: 'Pushes to your phone when a bot messages you and you haven’t seen it', group: 'You' },
  { slug: 'phone', name: 'Phone', icon: DEVICE_ICONS.iphone, hue: DEVICE_HUE, subtitle: 'Chat with your bots on your iPhone', group: 'You' },
]

const ORG: Tab[] = [
  { slug: 'general', name: 'General', icon: Settings02Icon, hue: 'text-hue-slate', subtitle: 'Your team’s name, website and logo', group: 'Organization' },
  { slug: 'people', name: 'People', icon: UserGroupIcon, hue: 'text-hue-amber', subtitle: 'Who’s on your team, and invite links', group: 'Organization' },
  { slug: 'memory', name: 'Memory', icon: AiBrain01Icon, hue: 'text-hue-violet', subtitle: 'Shared knowledge for everyone on your team and their bots', group: 'Organization' },
  { slug: 'models', name: 'AI Providers', icon: AiMagicIcon, hue: 'text-hue-violet', subtitle: 'Your plans, API keys and plan limits', group: 'Bots' },
  { slug: 'computers', name: 'Computers', icon: DEVICE_ICONS.server, hue: 'text-hue-teal', subtitle: 'Where your bots run commands and keep files', group: 'Resources' },
  { slug: 'usage', name: 'Usage', icon: Analytics01Icon, hue: 'text-hue-sky', subtitle: 'All-time AI tokens and compute time by bot', group: 'Resources' },
  { slug: 'billing', name: 'Billing', icon: Coins01Icon, hue: 'text-hue-amber', subtitle: 'Compute credits for your team', group: 'Resources' },
  { slug: 'voice', name: 'Voice', icon: Mic01Icon, hue: 'text-hue-teal', subtitle: 'Talk to your bots instead of typing', group: 'Bots' },
  { slug: 'connections', name: 'Connections', icon: PlugSocketIcon, hue: 'text-hue-red', subtitle: 'What your bots can read and use', group: 'Bots', href: '/connections' },
]
const ADMIN: Tab = { slug: 'admin', name: 'Admin', icon: ShieldUserIcon, hue: 'text-hue-green', subtitle: 'Updates and setup for the whole install', group: 'Organization' }

export function tabsFor({ owner = false, cloudUrl = null, updates = false, push = false }: { owner?: boolean; cloudUrl?: string | null; updates?: boolean; push?: boolean } = {}): Tab[] {
  const admin = owner && (!cloudUrl || updates) && ADMIN
  const you = push ? YOU : YOU.filter(({ slug }) => slug !== 'notifications')
  const org = cloudUrl ? ORG : ORG.filter(({ slug }) => slug !== 'billing')
  return [...you, ...org, ...admin ? [admin] : []]
}

export function sidebarGroups(tabs: Tab[]) {
  const groups = new Set(tabs.map(tab => tab.group))
  return Array.from(groups, group => ({ group, items: tabs.filter(tab => tab.group === group) }))
}
