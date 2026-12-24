import { Fragment, useEffect, useRef, type MouseEvent, type ReactNode } from 'react'
import { PHONE, useMedia } from '@/lib/media'
import { afterPageChange, PhoneHeader, PushList } from '@/components/push-list'
import { stepOf } from '@/lib/models'
import { useMe } from '@/db/people'
import { useSetup } from '@/db/setup'
import { Section, SettingsSkeleton } from '@/components/rows'
import { I } from '@/components/ui/icon'
import { AppWindow } from '@/components/window'
import { navigate, open, Redirect, useOpen, usePath } from '@/lib/router'
import { LoadError } from '@/components/error-note'
import { cn } from '@/lib/utils'
import { AppsSettings, AppsSheet, GitHubDialogs, GitHubRow } from '@/features/connections'
import { ClaudeLimits, ModelsSettings, ModelsStep } from '@/features/models'
import { PeopleSettings } from '@/features/people'
import { MemorySettings, AdminSettings, ComputersSettings, ConnectButton, ConnectedApps, GeneralSettings, NotificationSettings, PhoneSettings, ProfileSettings, SecuritySettings, UpdatesSettings, UsageReport, VoiceSettings, tabsFor, useUpdatesHere } from '@/features/settings'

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
    const target = phone && (path === '/connections' || path === '/settings/apps') && from.path.startsWith('/connections/')
      ? `[data-app-path="${CSS.escape(from.path)}"]`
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
  if (tab === 'billing') return <Redirect to="/settings/usage" />
  if (!current && tab) return <Redirect to="/settings" />
  const nav = <nav aria-label="Settings" className="no-scrollbar flex w-[220px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-hair bg-sidebar px-3 py-6 max-[840px]:w-[180px]">
    {tabs.map(({ slug, name, icon, hue, scope, external, href = `/settings/${slug}` }, index) => <Fragment key={slug}>
      {tabs[index - 1]?.scope !== scope && <span className={cn('px-3 pb-1 text-xs font-medium text-mute phone:hidden', index > 0 && 'pt-4')}>{scope === 'you' ? 'You' : 'Organization'}</span>}
      <a href={href} aria-current={slug === tab ? 'page' : undefined} {...external ? { target: '_blank', rel: 'noreferrer' } : { onClick: (event: MouseEvent) => { event.preventDefault(); navigate(href, true) } }}
        className={cn('flex min-h-10 shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-ink no-underline hover:bg-hover', slug === tab && 'bg-picked font-medium hover:bg-picked')}><I icon={icon} size={18} className={hue} /><span className="truncate">{name}</span>{external && <span className="ml-auto text-xs text-mute">↗</span>}</a>
    </Fragment>)}
  </nav>
  if (tab === 'memory') return <AppWindow label="Settings" nav={phone ? undefined : nav} onClose={onClose}>
    <MemorySettings />
  </AppWindow>
  const step = tab === 'models' ? stepOf(opened) : undefined
  const apps = section === 'connections' && Boolean(sheet)
  if (phone && !current) return <AppWindow label="Settings" onClose={onClose}>
    <PushList scrollKey="settings" label="Settings" head="Settings" items={tabs} group={(item) => item.scope === 'you' ? 'You' : 'Organization'} onPick={(slug) => navigate(`/settings/${slug}`)} />
  </AppWindow>
  if (phone && current && section === 'settings') return <AppWindow label="Settings" back={current.name} onClose={step ? () => open() : onClose}>
    {step ? <ModelsStep key={step} id={step} /> : <div data-page className="flex min-h-0 flex-1 flex-col">
      <PhoneHeader back label="Settings" title={current.name} onClose={() => navigate('/settings', true)} />
      <div key={tab} className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 pb-6">
        <div className="flex grow flex-col gap-6"><Tab phone tab={tab} opened={opened} /></div>
      </div>
    </div>}
  </AppWindow>
  if (phone && section === 'connections' && !sheet) return <AppWindow label="Apps" onClose={onClose}>
    <PhoneHeader label="Apps" title="Apps" />
    <div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-5"><Tab tab="apps" opened={opened} /></div>
  </AppWindow>
  return <AppWindow label="Settings" back={step ? current?.name ?? 'Models' : new URLSearchParams(location.search).has('for') ? 'Add an app' : 'Apps'} nav={phone ? undefined : nav} onClose={onClose}>
    {step && <ModelsStep key={step} id={step} />}
    {!step && apps && <AppsSheet />}
    {!step && !apps && <>
      <div className="shrink-0 pt-8 pr-[60px] pb-2 pl-[50px] max-[840px]:pl-[30px] phone:hidden">
        <div className="flex items-end justify-between gap-4">
          <div><h2 className="m-0 text-[24px]/[32px] font-semibold">{current?.name}</h2>
            <p className="m-0 mt-1 text-sm text-body">{current?.subtitle}</p></div>
          {tab === 'computers' && <ConnectButton />}
        </div>
      </div>
      <div key={tab} className="no-scrollbar fade-b flex min-h-0 flex-1 flex-col overflow-y-auto px-10 pt-5 pb-7 max-[840px]:px-5">
        <div className="flex grow flex-col gap-8"><Tab tab={tab} opened={opened} /></div>
      </div>
    </>}
  </AppWindow>
}

function AdminPage({ children }: { children: ReactNode }) {
  const updatesManaged = useSetup().data?.updatesManaged
  return <>
    {!updatesManaged && <Section title="Updates"><UpdatesSettings /></Section>}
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
    case 'usage': return <UsageReport phone={phone} claudeLimits={<ClaudeLimits />} />
    case 'models': return <ModelsSettings />
    case 'apps': return <AppsSettings />
    case 'people': return <PeopleSettings />
    default: return <GeneralSettings />
  }
}
