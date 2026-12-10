import { Fragment, type MouseEvent, type ReactNode } from 'react'
import { PhoneSettings } from '@/features/settings/components/phone'
import { SecuritySettings } from '@/features/settings/components/security'
import { isPhone } from '@/lib/native'
import { PHONE, useMedia } from '@/lib/media'
import { PushList, PushPage, SheetTitle } from '@/components/push-list'
import { ModelsSettings, ModelsStep, UsageSettings } from '@/features/models/models-settings'
import { stepOf } from '@/lib/models'
import { AdminSettings, Waitlist } from '@/features/settings/components/admin'
import { useWaitlistOpen } from '@/features/settings/api/admin'
import { GitHubDialogs, GitHubRow } from '@/features/connections/components/github-app'
import { PeopleSettings } from '@/features/people/people'
import { AppsSettings, AppsSheet } from '@/features/connections/components/connections-view'
import { tabsFor } from '@/features/settings/tabs'
import { useIsOwner } from '@/lib/queries/people'
import { UpdatesSettings } from '@/features/settings/components/updates'
import { VoiceSettings, GeneralSettings, ProfileSettings } from '@/features/settings/components/general'
import { BillingSettings } from '@/features/settings/components/billing'
import { useSetup } from '@/lib/queries/setup'
import { AppWindow, HOVER, I, PHONE_TABS, PICKED, Section } from '@/components/kit'
import { navigate, Redirect, useOpen, usePath } from '@/lib/router'
import { cn } from '@/lib/utils'

export function SettingsView({ tab: asked, onClose }: { tab: string; onClose: () => void }) {
  const phone = useMedia(PHONE)
  const setup = useSetup().data
  const owner = useIsOwner()
  const waitlist = useWaitlistOpen(!!setup?.cloudUrl && owner)
  const tabs = tabsFor({ owner, phone: isPhone(), cloudUrl: setup?.cloudUrl, waitlist })
  const tab = asked || (phone ? '' : 'people')
  const current = tabs.find(({ slug }) => slug === tab) ?? tabs[0]
  const nav = <nav aria-label="Settings" className={cn('no-scrollbar flex w-[220px] shrink-0 flex-col gap-0.5 overflow-y-auto px-3 py-4', PHONE_TABS)}>
    {tabs.map(({ slug, name, icon, hue, scope, external, href = `/settings/${slug}` }, index) => <Fragment key={slug}>
      {tabs[index - 1]?.scope !== scope && <span className={cn('px-[9px] pb-1 text-xs font-medium text-mute phone:hidden', index > 0 && 'pt-4')}>{scope === 'you' ? 'You' : 'Organization'}</span>}
      <a href={href} aria-current={slug === tab ? 'page' : undefined} {...external ? { target: '_blank', rel: 'noreferrer' } : { onClick: (event: MouseEvent) => { event.preventDefault(); navigate(href, true) } }}
        className={cn('flex items-center gap-[9px] rounded-lg px-[9px] py-[6px] text-sm text-ink no-underline', HOVER, slug === tab && PICKED)}><I icon={icon} size={18} className={hue} /><span className="truncate">{name}</span>{external && <span className="ml-auto text-xs text-mute">↗</span>}</a>
    </Fragment>)}
  </nav>
  const opened = useOpen()
  const step = tab === 'models' || tab === 'subscriptions' ? stepOf(opened) : undefined
  const [section, sheet] = usePath().split('/').slice(1)
  const apps = section === 'connections' && Boolean(sheet)
  if (phone && section === 'connections' && !sheet) return <AppWindow label="Apps" onClose={onClose}>
    <div className="pt-4"><SheetTitle title="Apps" /></div>
    <div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-[calc(var(--safe-bottom)+40px)]"><Tab tab="apps" opened={opened} /></div>
  </AppWindow>
  if (phone && !step && !apps) return <AppWindow label="Settings" onClose={onClose}>
    {tabs.some(({ slug }) => slug === tab) && current
      ? <PushPage key={tab} back="Settings" label={current.name} onBack={() => navigate('/settings', true)}>
        <div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-[calc(var(--safe-bottom)+40px)]">
          <div className="flex flex-col gap-9"><Tab tab={tab} opened={opened} /></div>
        </div>
      </PushPage>
      : <PushList head={<h2 className="m-0 text-[24px]/[32px] font-semibold">Settings</h2>} items={tabs} onPick={(slug) => { const picked = tabs.find((each) => each.slug === slug); if (picked?.external && picked.href) window.open(picked.href, '_blank', 'noreferrer'); else navigate(`/settings/${slug}`, true) }} />}
  </AppWindow>
  return <AppWindow label="Settings" back={step ? current?.name ?? 'Models' : new URLSearchParams(location.search).has('for') ? 'Add an app' : 'Apps'} nav={phone ? undefined : nav} onClose={onClose}>
    {step && <ModelsStep id={step} />}
    {!step && apps && <AppsSheet />}
    {!step && !apps && <>
      <div className="shrink-0 pt-9 pr-[60px] pb-2 pl-[58px] phone:hidden">
        <h2 className="m-0 text-[24px]/[32px] font-semibold">{current?.name}</h2>
        <p className="m-0 mt-1 text-sm text-body">{current?.subtitle}</p>
      </div>
      <div key={tab} className="no-scrollbar fade-b flex min-h-0 flex-1 flex-col overflow-y-auto px-12 pt-7 pb-12 phone:px-4 phone:pt-4">
        <div className="flex flex-col gap-10"><Tab tab={tab} opened={opened} /></div>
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

function Tab({ tab, opened }: { tab: string; opened: string | null }) {
  const cloud = !!useSetup().data?.cloudUrl
  switch (tab) {
    case 'admin': return cloud ? <Waitlist /> : <AdminPage><AdminSettings githubRow={<GitHubRow />} githubDialog={(extra) => <GitHubDialogs opened={opened} extra={extra} />} /></AdminPage>
    case 'phone': return <PhoneSettings />
    case 'security': return <SecuritySettings />
    case 'profile': return <ProfileSettings />
    case 'appearance': return <Redirect to="/settings/profile" />
    case 'voice': return <VoiceSettings />
    case 'billing': return <BillingSettings />
    case 'subscriptions': return <Redirect to="/settings/models" />
    case 'usage': return <UsageSettings />
    case 'models': return <ModelsSettings />
    case 'apps': return <AppsSettings />
    case 'updates': return <Redirect to="/settings/admin" />
    case 'people': return <PeopleSettings />
    default: return <GeneralSettings />
  }
}
