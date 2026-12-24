import type { IconSvgElement } from '@hugeicons/react'
import { DEVICE_HUE, DEVICE_ICONS } from '../../lib/computers.ts'
import { AiBrain01Icon, AiMagicIcon, Analytics01Icon, Coins01Icon, McpServerIcon, SecurityCheckIcon, Mic01Icon, Notification01Icon, PlugSocketIcon, Settings02Icon, ShieldUserIcon, UserCircleIcon, UserGroupIcon } from '@hugeicons/core-free-icons'

type Scope = 'you' | 'org'
type Tab = { slug: string; name: string; icon: IconSvgElement; hue: string; subtitle: string; scope: Scope; href?: string; external?: boolean }

const YOU: Tab[] = [
  { slug: 'profile', name: 'Profile', icon: UserCircleIcon, hue: 'text-hue-slate', subtitle: 'Your name and how OpenHut looks', scope: 'you' },
  { slug: 'security', name: 'Security', icon: SecurityCheckIcon, hue: 'text-hue-green', subtitle: 'A second step when you sign in', scope: 'you' },
  { slug: 'mcp', name: 'MCP', icon: McpServerIcon, hue: 'text-hue-violet', subtitle: 'Run your bots from T3 Code, Claude Code and Codex', scope: 'you' },
  { slug: 'notifications', name: 'Notifications', icon: Notification01Icon, hue: 'text-hue-blue', subtitle: 'Pushes to your phone when a bot messages you and you haven’t seen it', scope: 'you' },
  { slug: 'phone', name: 'Phone', icon: DEVICE_ICONS.iphone, hue: DEVICE_HUE, subtitle: 'Chat with your bots on your iPhone', scope: 'you' },
]

const ORG: Tab[] = [
  { slug: 'general', name: 'General', icon: Settings02Icon, hue: 'text-hue-slate', subtitle: 'Your team’s name, website and logo', scope: 'org' },
  { slug: 'people', name: 'People', icon: UserGroupIcon, hue: 'text-hue-amber', subtitle: 'Who’s on your team, and invite links', scope: 'org' },
  { slug: 'memory', name: 'Memory', icon: AiBrain01Icon, hue: 'text-hue-violet', subtitle: 'Shared knowledge for everyone on your team and their bots', scope: 'org' },
  { slug: 'models', name: 'AI Providers', icon: AiMagicIcon, hue: 'text-hue-violet', subtitle: 'Your plans, API keys and plan limits', scope: 'org' },
  { slug: 'computers', name: 'Computers', icon: DEVICE_ICONS.server, hue: 'text-hue-teal', subtitle: 'Where your bots run commands and keep files', scope: 'org' },
  { slug: 'usage', name: 'Usage', icon: Analytics01Icon, hue: 'text-hue-sky', subtitle: 'All-time AI tokens and compute time by bot', scope: 'org' },
  { slug: 'billing', name: 'Billing', icon: Coins01Icon, hue: 'text-hue-amber', subtitle: 'Compute credits for your team', scope: 'org' },
  { slug: 'voice', name: 'Voice', icon: Mic01Icon, hue: 'text-hue-teal', subtitle: 'Talk to your bots instead of typing', scope: 'org' },
  { slug: 'apps', name: 'Apps', icon: PlugSocketIcon, hue: 'text-hue-red', subtitle: 'What your bots can read and use', scope: 'org', href: '/connections' },
]
const ADMIN: Tab = { slug: 'admin', name: 'Admin', icon: ShieldUserIcon, hue: 'text-hue-green', subtitle: 'Updates and setup for the whole install', scope: 'org' }

export function tabsFor({ owner = false, cloudUrl = null, updates = false, push = false }: { owner?: boolean; cloudUrl?: string | null; updates?: boolean; push?: boolean } = {}): Tab[] {
  const admin = owner && (!cloudUrl || updates) && ADMIN
  const you = push ? YOU : YOU.filter(({ slug }) => slug !== 'notifications')
  const org = cloudUrl ? ORG : ORG.filter(({ slug }) => slug !== 'billing')
  return [...you, ...org, ...admin ? [admin] : []]
}
