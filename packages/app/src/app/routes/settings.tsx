import { Fragment, useEffect, useRef, type MouseEvent, type ReactNode } from 'react'
import { PhoneSettings } from '@/features/settings/components/phone'
import { SecuritySettings } from '@/features/settings/components/security'
import { NotificationSettings } from '@/features/settings/components/notifications'
import { isPhone } from '@/lib/native'
import { PHONE, useMedia } from '@/lib/media'
import { afterPageChange, PhoneHeader, PushList, PushPage } from '@/components/push-list'
import { ModelsSettings, ModelsStep, UsageSettings } from '@/features/models/models-settings'
import { stepOf } from '@/lib/models'
import { AdminSettings } from '@/features/settings/components/admin'
import { useUpdatesHere } from '@/features/settings/api/admin'
import { GitHubDialogs, GitHubRow } from '@/features/connections/components/github-app'
import { PeopleSettings } from '@/features/people/people'
import { AppsSettings, AppsSheet } from '@/features/connections/components/connections-view'
import { tabsFor } from '@/features/settings/tabs'
import { useMe } from '@/lib/queries/people'
import { UpdatesSettings } from '@/features/settings/components/updates'
import { VoiceSettings, GeneralSettings, ProfileSettings } from '@/features/settings/components/general'
import { UsageReport } from '@/features/settings/components/usage'
import { useSetup } from '@/lib/queries/setup'
import { AppWindow, HOVER, I, PICKED, Section, SettingsSkeleton } from '@/components/kit'
import { navigate, Redirect, useOpen, usePath } from '@/lib/router'
import { ErrorNote } from '@/components/error-note'
import { cn } from '@/lib/utils'

export function SettingsView({ tab: asked, onClose }: { tab: string; onClose: () => void }) {
  const phone = useMedia(PHONE)
  const setup = useSetup()
  const me = useMe().data
  const owner = me?.user.role === 'owner'
  const legacy = !!setup.data?.cloudUrl && owner && me?.canUpdate === undefined && !isPhone()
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
  if (!setup.data) return <AppWindow label="Settings" onClose={onClose}>
    {phone && <PhoneHeader label="Settings" title="Settings" />}
    {setup.error ? <ErrorNote message={setup.error.message} /> : <SettingsSkeleton count={5} />}
  </AppWindow>
  const checking = legacy && admin.isPending
  const tabs = tabsFor({ owner, phone: isPhone(), cloudUrl: setup.data.cloudUrl, updates: me?.canUpdate ?? admin.data?.updates, push: setup.data.push })
  const tab = asked || (phone ? '' : 'people')
  const current = tabs.find(({ slug }) => slug === tab)
  if (tab === 'admin' && checking) return <AppWindow label="Settings" onClose={onClose}>{phone && <PhoneHeader label="Admin" title="Admin" />}<SettingsSkeleton /></AppWindow>
  if (tab === 'appearance') return <Redirect to="/settings/profile" />
  if (tab === 'subscriptions') return <Redirect to={`/settings/models${location.search}`} />
  if (tab === 'updates') return <Redirect to="/settings/admin" />
  if (tab === 'billing') return <Redirect to="/settings/usage" />
  if (!current && tab) return <Redirect to="/settings" />
  const nav = <nav aria-label="Settings" className="no-scrollbar flex w-[220px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-hair bg-sidebar px-3 py-6 max-[840px]:w-[180px]">
    {tabs.map(({ slug, name, icon, hue, scope, external, href = `/settings/${slug}` }, index) => <Fragment key={slug}>
      {tabs[index - 1]?.scope !== scope && <span className={cn('px-3 pb-1 text-xs font-medium text-mute phone:hidden', index > 0 && 'pt-4')}>{scope === 'you' ? 'You' : 'Organization'}</span>}
      <a href={href} aria-current={slug === tab ? 'page' : undefined} {...external ? { target: '_blank', rel: 'noreferrer' } : { onClick: (event: MouseEvent) => { event.preventDefault(); navigate(href, true) } }}
        className={cn('flex min-h-10 shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-ink no-underline', HOVER, slug === tab && [PICKED, 'font-medium'])}><I icon={icon} size={18} className={hue} /><span className="truncate">{name}</span>{external && <span className="ml-auto text-xs text-mute">↗</span>}</a>
    </Fragment>)}
  </nav>
  const step = tab === 'models' ? stepOf(opened) : undefined
  const apps = section === 'connections' && Boolean(sheet)
  if (phone && section === 'connections' && !sheet) return <AppWindow label="Apps" onClose={onClose}>
    <PhoneHeader label="Apps" title="Apps" />
    <div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-5"><Tab tab="apps" opened={opened} /></div>
  </AppWindow>
  if (phone && !step && !apps) return <AppWindow label="Settings" onClose={onClose}>
    <PushList label="Settings" head="Settings" items={tabs} group={(item) => item.scope === 'you' ? 'You' : 'Organization'} onPick={(slug) => { const picked = tabs.find((each) => each.slug === slug); if (picked?.external && picked.href) window.open(picked.href, '_blank', 'noreferrer'); else navigate(`/settings/${slug}`) }} />
    {current && <PushPage key={tab} back="Settings" label={current.name} onBack={() => history.state?.from === '/settings' ? history.back() : navigate('/settings', true)}>
      <div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-5"
        onFocusCapture={({ target, currentTarget }) => {
          // A restored button can be inside the scrollport but under the home indicator.
          if (currentTarget.contains(target) && target.matches('button, a')) {
            requestAnimationFrame(() => { if (document.activeElement === target) target.scrollIntoView({ block: 'nearest' }) })
          }
        }}>
        <div className="flex grow flex-col gap-6"><Tab phone tab={tab} opened={opened} /></div>
      </div>
    </PushPage>}
  </AppWindow>
  return <AppWindow label="Settings" back={step ? current?.name ?? 'Models' : new URLSearchParams(location.search).has('for') ? 'Add an app' : 'Apps'} nav={phone ? undefined : nav} onClose={onClose}>
    {step && <ModelsStep key={step} id={step} />}
    {!step && apps && <AppsSheet />}
    {!step && !apps && <>
      <div className="shrink-0 pt-8 pr-[60px] pb-2 pl-[50px] max-[840px]:pl-[30px] phone:hidden">
        <div className="flex items-end justify-between gap-4">
          <div><h2 className="m-0 text-[24px]/[32px] font-semibold">{current?.name}</h2>
            <p className="m-0 mt-1 text-sm text-body">{current?.subtitle}</p></div>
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
    case 'notifications': return <NotificationSettings />
    case 'profile': return <ProfileSettings />
    case 'voice': return <VoiceSettings />
    case 'usage': return <><UsageReport phone={phone} /><UsageSettings /></>
    case 'models': return <ModelsSettings />
    case 'apps': return <AppsSettings />
    case 'people': return <PeopleSettings />
    default: return <GeneralSettings />
  }
}
