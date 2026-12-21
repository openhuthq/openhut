import { Fragment, useEffect, useRef, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { isPhone } from '@/lib/native'
import { PHONE, useMedia } from '@/lib/media'
import { PhonePage } from '@/app/layout/phone-page'
import { usePhoneBack } from '@/lib/layout'
import { afterPageChange, PhoneHeader, PushList, PushPage, SheetClose } from '@/components/push-list'
import { stepOf } from '@/lib/models'
import { useMe } from '@/db/people'
import { useSetup } from '@/db/setup'
import { Section, SettingsSkeleton } from '@/components/rows'
import { I } from '@/components/ui/icon'
import { AppWindow, InWindow } from '@/components/window'
import { navigate, open, Redirect, useOpen, usePath } from '@/lib/router'
import { ErrorNote } from '@/components/error-note'
import { cn } from '@/lib/utils'
import { AppsSettings, AppsSheet, GitHubDialogs, GitHubRow } from '@/features/connections'
import { ModelsSettings, ModelsStep, UsageSettings } from '@/features/models'
import { PeopleSettings } from '@/features/people'
import { AdminSettings, GeneralSettings, NotificationSettings, PhoneSettings, ProfileSettings, SecuritySettings, UpdatesSettings, UsageReport, VoiceSettings, tabsFor, useUpdatesHere } from '@/features/settings'

export function SettingsView({ tab: asked, inline = false, onClose }: { tab: string; inline?: boolean; onClose: () => void }) {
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
  if (!setup.data) {
    if (inline) return <section aria-label="Settings" className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas">
      <header className="flex h-13 shrink-0 items-center px-4"><h1 className="m-0 text-[20px]/[26px] font-semibold tracking-[-.02em] text-ink">Settings</h1></header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">{setup.error ? <ErrorNote message={setup.error.message} /> : <SettingsSkeleton count={5} />}</div>
    </section>
    return <AppWindow label="Settings" onClose={onClose}>
      {phone && <PhoneHeader label="Settings" title="Settings" />}
      {setup.error ? <ErrorNote message={setup.error.message} /> : <SettingsSkeleton count={5} />}
    </AppWindow>
  }
  const checking = legacy && admin.isPending
  const tabs = tabsFor({ owner, phone: isPhone(), cloudUrl: setup.data.cloudUrl, updates: me?.canUpdate ?? admin.data?.updates, push: setup.data.push })
  const tab = asked || (phone ? '' : 'people')
  const current = tabs.find(({ slug }) => slug === tab)
  if (tab === 'admin' && checking) {
    if (inline) return <>
      <PushList inline scrollKey="settings" label="Settings" head="Settings" items={tabs} group={(item) => item.scope === 'you' ? 'You' : 'Organization'} onPick={(slug) => navigate(`/settings/${slug}`)} />
      {createPortal(<PhonePage key="admin" to="/settings" nested={false} enter><InlineSettingsPage title="Admin"><SettingsSkeleton /></InlineSettingsPage></PhonePage>, document.body)}
    </>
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
  const step = tab === 'models' ? stepOf(opened) : undefined
  const apps = section === 'connections' && Boolean(sheet)
  if (inline) {
    const pick = (slug: string) => {
      const picked = tabs.find((each) => each.slug === slug)
      if (picked?.external && picked.href) window.open(picked.href, '_blank', 'noreferrer')
      else navigate(`/settings/${slug}`)
    }
    return <>
      <PushList inline scrollKey="settings" label="Settings" head="Settings" items={tabs} group={(item) => item.scope === 'you' ? 'You' : 'Organization'} onPick={pick} />
      {current && createPortal(<PhonePage key={tab} to="/settings" nested={false} enter={!step}>
        <InlineSettingsPage title={current.name} step={step}>
          <Tab phone tab={tab} opened={opened} />
        </InlineSettingsPage>
      </PhonePage>, document.body)}
    </>
  }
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

function InlineSettingsPage({ title, step, children }: { title: string; step?: ReturnType<typeof stepOf>; children: ReactNode }) {
  const back = usePhoneBack()
  return <InWindow value="Settings"><SheetClose value={back}>
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
      <div data-moves inert={!!step} aria-hidden={!!step || undefined} className="push-under flex min-h-0 min-w-0 flex-1 flex-col">
        <PhoneHeader back label="Settings" title={title} onClose={back} />
        <div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 pb-6"
          onFocusCapture={({ target, currentTarget }) => {
            if (currentTarget.contains(target) && target.matches('button, a')) {
              requestAnimationFrame(() => { if (document.activeElement === target) target.scrollIntoView({ block: 'nearest' }) })
            }
          }}>
          <div className="flex grow flex-col gap-6">{children}</div>
        </div>
      </div>
      {step && <PhonePage key={step} to="/settings/models" onBack={() => open()}>
        <InlineStep title={title} id={step} />
      </PhonePage>}
    </div>
  </SheetClose></InWindow>
}

function InlineStep({ title, id }: { title: string; id: NonNullable<ReturnType<typeof stepOf>> }) {
  const back = usePhoneBack()
  return <InWindow value={title}><SheetClose value={back}>
    <section aria-label={title} className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas">
      <ModelsStep key={id} id={id} />
    </section>
  </SheetClose></InWindow>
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
