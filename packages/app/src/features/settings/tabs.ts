import type { IconSvgElement } from '@hugeicons/react'
import { DEVICE_HUE, DEVICE_ICONS } from '../../lib/computers.ts'
import { AiMagicIcon, CloudDownloadIcon, Coins01Icon, Mic01Icon, PlugSocketIcon, Settings02Icon, ShieldUserIcon, SparklesIcon, Sun03Icon, UserCircleIcon, UserGroupIcon } from '@hugeicons/core-free-icons'

export type Scope = 'you' | 'org'
export type Tab = { slug: string; name: string; icon: IconSvgElement; hue: string; subtitle: string; scope: Scope; href?: string; external?: boolean }

const YOU: Tab[] = [
  { slug: 'profile', name: 'Profile', icon: UserCircleIcon, hue: 'text-hue-slate', subtitle: 'Your name, face and email', scope: 'you' },
  { slug: 'appearance', name: 'Appearance', icon: Sun03Icon, hue: 'text-hue-slate', subtitle: 'How OpenHut looks for you', scope: 'you' },
  { slug: 'subscriptions', name: 'Subscriptions', icon: SparklesIcon, hue: 'text-hue-violet', subtitle: 'Your own plans. Agents use them for turns you start, and never for anyone else', scope: 'you' },
  { slug: 'billing', name: 'Billing', icon: Coins01Icon, hue: 'text-hue-amber', subtitle: 'Your balance. Organizations you own spend from it', scope: 'you', external: true },
  { slug: 'phone', name: 'Phone', icon: DEVICE_ICONS.iphone, hue: DEVICE_HUE, subtitle: 'Chat with your agents on your iPhone', scope: 'you' },
]

const ORG: Tab[] = [
  { slug: 'general', name: 'General', icon: Settings02Icon, hue: 'text-hue-slate', subtitle: 'Your team’s name, website and logo. Applies to everyone', scope: 'org' },
  { slug: 'people', name: 'People', icon: UserGroupIcon, hue: 'text-hue-amber', subtitle: 'Who’s on your team, and invite links', scope: 'org' },
  { slug: 'computers', name: 'Computers', icon: DEVICE_ICONS.mac, hue: DEVICE_HUE, subtitle: 'Where your agents run', scope: 'org' },
  { slug: 'models', name: 'Models', icon: AiMagicIcon, hue: 'text-hue-violet', subtitle: 'Shared by everyone. Each agent picks its own model', scope: 'org' },
  { slug: 'voice', name: 'Voice', icon: Mic01Icon, hue: 'text-hue-red', subtitle: 'Talk to your agents instead of typing', scope: 'org' },
  { slug: 'apps', name: 'Apps', icon: PlugSocketIcon, hue: 'text-hue-red', subtitle: 'What your agents can read and use', scope: 'org', href: '/connections' },
  { slug: 'updates', name: 'Updates', icon: CloudDownloadIcon, hue: 'text-hue-sky', subtitle: 'One update for the whole install', scope: 'org' },
]
const ADMIN: Tab = { slug: 'admin', name: 'Admin', icon: ShieldUserIcon, hue: 'text-hue-green', subtitle: 'For the whole install', scope: 'org' }

const NOT_ON_PHONE = new Set(['computers', 'phone', 'updates', 'admin'])

export function tabsFor({ admin = false, phone = false, cloudUrl = null, updatesManaged = false }: { admin?: boolean; phone?: boolean; cloudUrl?: string | null; updatesManaged?: boolean } = {}): Tab[] {
  const you = YOU.flatMap((tab) => {
    if (tab.slug !== 'billing') return [tab]
    return cloudUrl ? [{ ...tab, href: `${cloudUrl}/billing` }] : []
  })
  const org = ORG.filter((tab) => !(tab.slug === 'updates' && updatesManaged))
  const tabs = [...you, ...org, ...admin ? [ADMIN] : []]
  return phone ? tabs.filter(({ slug }) => !NOT_ON_PHONE.has(slug)) : tabs
}
