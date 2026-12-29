import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react'
import { ArrowLeft01Icon } from '@hugeicons/core-free-icons'
import { fromOtherPage, hasParentEntry } from '@/app/routes'
import { SIDEBAR_WIDTH } from '@/app/layout/sidebar-row'
import { Button } from '@/components/ui/button'
import { PHONE, useMedia } from '@/lib/media'
import { afterPageChange, PhoneHeader, PushList } from '@/components/push-list'
import { stepOf } from '@/lib/models'
import { useMe } from '@/db/people'
import { useSetup } from '@/db/setup'
import { useInstallSettings } from '@/db/install-settings'
import { Section, SettingsSkeleton } from '@/components/rows'
import { I } from '@/components/ui/icon'
import { AppWindow } from '@/components/window'
import { navigate, open, Redirect, underneath, useOpen, usePath } from '@/lib/router'
import { LoadError } from '@/components/error-note'
import { cn } from '@/lib/utils'
import { ConnectionsSettings, ConnectionsSheet, GitHubDialogs, GitHubRow } from '@/features/connections'
import { ModelsSettings, ModelsStep } from '@/features/models'
import { InviteButton, PeopleSettings } from '@/features/people'
import { MemoryAction, MemorySettings, AdminSettings, BillingSettings, ComputersSettings, ConnectButton, ConnectedApps, GeneralSettings, NotificationSettings, PhoneSettings, ProfileSettings, SecuritySettings, UpdatesSettings, UsageReport, VoiceSettings, sidebarGroups, tabsFor, useUpdatesHere } from '@/features/settings'

export function SettingsView({ tab: asked, onClose }: { tab: string; onClose: () => void }) {
  const phone = useMedia(PHONE)
  const setup = useSetup()
  const me = useMe().data
  const owner = me?.user.role === 'owner'
  const legacy = !!setup.data?.cloudUrl && owner && me?.canUpdate === undefined
  const admin = useUpdatesHere(legacy)
  const opened = useOpen()
  const path = usePath()
  const [section, sheet] = path.split('/').slice(1)
  const previous = useRef({ path, opened })
  useEffect(() => {
    const from = previous.current
    previous.current = { path, opened }
    // A connection replaces the list, so its original link no longer exists on return.
    const target = phone && (path === '/connections' || path === '/settings/connections') && from.path.startsWith('/connections/')
      ? `[data-connection-path="${CSS.escape(from.path)}"]`
      : path === '/settings/admin' && !opened && from.opened
        ? `[data-admin-step="${CSS.escape(from.opened)}"]` : undefined
    if (!target) return
    return afterPageChange(() => {
      const row = document.querySelector<HTMLElement>(target)
      if (row?.closest('[inert], [aria-hidden=true]')) return
      row?.focus({ preventScroll: true })
      row?.scrollIntoView({ block: 'nearest' })
    })
  }, [phone, path, opened])
  if (!setup.data) {
    return <AppWindow label="Settings" onClose={onClose}>
      {phone && <PhoneHeader label="Settings" title="Settings" />}
      {setup.error ? <LoadError of={setup} /> : <SettingsSkeleton count={5} />}
    </AppWindow>
  }
  const checking = legacy && admin.isPending
  const tabs = tabsFor({ owner, cloudUrl: setup.data.cloudUrl, updates: me?.canUpdate ?? admin.data?.updates, push: setup.data.push })
  const tab = asked || (phone ? '' : 'people')
  const current = tabs.find(({ slug }) => slug === tab)
  if (tab === 'admin' && checking) {
    return <AppWindow label="Settings" onClose={onClose}>{phone && <PhoneHeader label="Admin" title="Admin" />}<SettingsSkeleton /></AppWindow>
  }
  if (tab === 'appearance') return <Redirect to="/settings/profile" />
  if (tab === 'subscriptions') return <Redirect to={`/settings/models${location.search}`} />
  if (tab === 'updates') return <Redirect to="/settings/admin" />
  if (!current && tab) return <Redirect to="/settings" />
  const nav = !phone && <SettingsSidebar tabs={tabs} tab={tab} onClose={onClose} />
  const step = tab === 'models' ? stepOf(opened) : undefined
  const connection = section === 'connections' && Boolean(sheet)
  const up = () => {
    if (opened) return open()
    const page = `/settings/${tab}`
    if (location.search ? hasParentEntry(history.state?.from, page) : fromOtherPage()) history.back()
    else navigate(location.search ? page : '/settings', true)
  }
  if (phone && !current) return <AppWindow label="Settings" onClose={onClose}>
    <PushList scrollKey="settings" label="Settings" head="Settings" items={tabs} group={(item) => item.group === 'You' ? 'You' : 'Organization'} onPick={(slug) => navigate(`/settings/${slug}`)} />
  </AppWindow>
  if (phone && current && section === 'settings') return <AppWindow label="Settings" back={current.name} onClose={step ? () => open() : onClose}>
    {step ? <ModelsStep key={step} id={step} /> : <div data-page className="flex min-h-0 flex-1 flex-col">
      <PhoneHeader back label="Settings" title={current.name} action={ACTIONS[tab]} onClose={up} />
      <div key={tab} className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 pb-6">
        <div className="flex grow flex-col gap-6"><Tab phone tab={tab} opened={opened} /></div>
      </div>
    </div>}
  </AppWindow>
  if (phone && section === 'connections' && !sheet) return <AppWindow label="Connections" onClose={onClose}>
    <PhoneHeader label="Connections" title="Connections" />
    <div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-5"><Tab tab="connections" opened={opened} /></div>
  </AppWindow>
  return <AppWindow label="Settings" back={step ? current?.name ?? 'AI Providers' : new URLSearchParams(location.search).has('for') ? 'Add connection' : 'Connections'} nav={nav} onClose={onClose}>
    {step && <ModelsStep key={step} id={step} />}
    {!step && connection && <ConnectionsSheet />}
    {!step && !connection && <>
      <div className="shrink-0 px-[50px] pt-8 pb-2 max-[840px]:px-[30px] phone:hidden">
        <div className="flex items-start justify-between gap-4">
          <div><h2 className="m-0 text-2xl font-semibold">{current?.name}</h2>
            <p className="m-0 mt-1 text-sm text-body">{current?.subtitle}</p></div>
          <div className="flex h-8 shrink-0 items-center empty:hidden">{ACTIONS[tab]}</div>
        </div>
      </div>
      <div key={tab} className="no-scrollbar fade-b flex min-h-0 flex-1 flex-col overflow-y-auto px-10 pt-5 pb-7 max-[840px]:px-5">
        <div className="flex grow flex-col gap-8"><Tab tab={tab} opened={opened} /></div>
      </div>
    </>}
  </AppWindow>
}

const ACTIONS: Record<string, ReactNode> = { computers: <ConnectButton />, memory: <MemoryAction />, people: <InviteButton /> }

function SettingsSidebar({ tabs, tab, onClose }: { tabs: ReturnType<typeof tabsFor>; tab: string; onClose: () => void }) {
  const follow = (event: MouseEvent, href: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    underneath(() => navigate(href, true))
  }
  return <nav aria-label="Settings" className={cn('flex shrink-0 flex-col px-3 py-4 max-[840px]:w-[180px]', SIDEBAR_WIDTH)}>
    <Button variant="quiet" size="sm" onClick={onClose} className="mb-2 self-start">
      <I icon={ArrowLeft01Icon} size={16} />Back to app
    </Button>
    <div className="no-scrollbar min-h-0 overflow-y-auto">
      {sidebarGroups(tabs).map(({ group, items }) => <div key={group} role="group" aria-label={group} className="mb-4 last:mb-0">
        <div className="px-3 py-1 text-xs font-medium text-mute">{group}</div>
        {items.map(({ slug, name, icon, hue, external, href = `/settings/${slug}` }) =>
          <a key={slug} href={href} aria-current={slug === tab ? 'page' : undefined} {...external ? { target: '_blank', rel: 'noreferrer' } : { onClick: (event: MouseEvent) => follow(event, href) }}
            className={cn('flex min-h-9 items-center gap-3 rounded-lg px-3 py-1.5 text-sm text-ink no-underline hover:bg-hover', slug === tab && 'bg-picked font-medium hover:bg-picked')}>
            <I icon={icon} size={18} className={hue} /><span className="truncate">{name}</span>{external && <span className="ml-auto text-xs text-mute">↗</span>}
          </a>)}
      </div>)}
    </div>
  </nav>
}

function AdminPage({ children }: { children: ReactNode }) {
  const updatesManaged = useSetup().data?.updatesManaged
  const settings = useInstallSettings()
  const failed = !!settings.error && !settings.data
  return <>
    {!updatesManaged && !failed && <Section title="Updates"><UpdatesSettings /></Section>}
    {children}
  </>
}

function Tab({ tab, opened, phone }: { phone?: boolean; tab: string; opened: string | null }) {
  const cloud = !!useSetup().data?.cloudUrl
  switch (tab) {
    case 'admin': return cloud ? <Section title="Updates"><UpdatesSettings /></Section> : <AdminPage><AdminSettings githubRow={<GitHubRow />} githubDialog={(extra) => <GitHubDialogs opened={opened} extra={extra} />} /></AdminPage>
    case 'phone': return <PhoneSettings />
    case 'security': return <SecuritySettings />
    case 'mcp': return <ConnectedApps />
    case 'notifications': return <NotificationSettings />
    case 'profile': return <ProfileSettings />
    case 'voice': return <VoiceSettings />
    case 'computers': return <ComputersSettings />
    case 'usage': return <UsageReport />
    case 'billing': return <BillingSettings phone={phone} />
    case 'models': return <ModelsSettings />
    case 'connections': return <ConnectionsSettings />
    case 'people': return <PeopleSettings />
    case 'memory': return <MemorySettings />
    default: return <GeneralSettings />
  }
}
