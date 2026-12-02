import { PhoneSettings } from '@/features/settings/components/phone'
import { isPhone } from '@/lib/native'
import { PHONE, useMedia } from '@/lib/media'
import { PushList, PushPage } from '@/components/push-list'
import { ComputersSettings } from '@/features/settings/components/computers'
import { ModelsSettings, ModelsStep } from '@/features/models/models-settings'
import { stepOf } from '@/lib/models'
import { AdminSettings } from '@/features/settings/components/admin'
import { GitHubDialogs, GitHubRow } from '@/features/connections/components/github-app'
import { PeopleSettings } from '@/features/people/people'
import { AppsSettings, AppsSheet } from '@/features/connections/components/connections-view'
import { tabsFor } from '@/features/settings/tabs'
import { useIsAdmin } from '@/lib/queries/people'
import { UpdatesSettings } from '@/features/settings/components/updates'
import { GeneralSettings } from '@/features/settings/components/general'
import { AppWindow, HOVER, I, PHONE_TABS, PICKED } from '@/components/kit'
import { navigate, useOpen, usePath } from '@/lib/router'
import { cn } from '@/lib/utils'

export function SettingsView({ tab: asked, onClose }: { tab: string; onClose: () => void }) {
  const phone = useMedia(PHONE)
  const tabs = tabsFor({ admin: useIsAdmin(), phone: isPhone() })
  const tab = asked || (phone ? '' : 'people')
  const current = tabs.find(({ slug }) => slug === tab) ?? tabs[0]
  const nav = <nav aria-label="Settings" className={cn('no-scrollbar flex w-[198px] shrink-0 flex-col gap-0.5 overflow-y-auto px-3 py-4', PHONE_TABS)}>
    {tabs.map(({ slug, name, icon, hue, href = `/settings/${slug}` }) => <a key={slug} href={href} aria-current={slug === tab ? 'page' : undefined} onClick={(event) => { event.preventDefault(); navigate(href, true) }}
      className={cn('flex items-center gap-[9px] rounded-lg px-[9px] py-[7px] text-[13px]/[18px] text-ink no-underline', HOVER, slug === tab && PICKED)}><I icon={icon} size={18} className={hue} /><span className="truncate">{name}</span></a>)}
  </nav>
  const opened = useOpen()
  const step = tab === 'models' ? stepOf(opened) : undefined
  const [section, sheet] = usePath().split('/').slice(1)
  const apps = section === 'connections' && Boolean(sheet)
  if (phone && section === 'connections' && !sheet) return <AppWindow label="Apps" onClose={onClose}>
    <h2 className="m-0 px-4 pt-6 pb-3 text-[22px]/[28px] font-semibold">Apps</h2>
    <div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-[calc(var(--safe-bottom)+40px)]"><Tab tab="apps" opened={opened} /></div>
  </AppWindow>
  if (phone && !step && !apps) return <AppWindow label="Settings" onClose={onClose}>
    {tabs.some(({ slug }) => slug === tab) && current
      ? <PushPage key={tab} back="Settings" label={current.name} onBack={() => navigate('/settings', true)}>
        <div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-[calc(var(--safe-bottom)+40px)]">
          <div className="flex flex-col gap-9"><Tab tab={tab} opened={opened} /></div>
        </div>
      </PushPage>
      : <PushList head={<h2 className="m-0 text-[28px]/[34px] font-bold">Settings</h2>} items={tabs} onPick={(slug) => { const href = tabs.find((each) => each.slug === slug)?.href ?? `/settings/${slug}`; navigate(href, true) }} />}
  </AppWindow>
  return <AppWindow label="Settings" back={step ? 'Models' : 'Apps'} nav={phone ? undefined : nav} onClose={onClose}>
    {step && <ModelsStep id={step} />}
    {!step && apps && <AppsSheet />}
    {!step && !apps && <>
      <div className="shrink-0 pt-[26px] pr-[52px] pb-1.5 pl-[34px] phone:hidden">
        <h2 className="m-0 text-[15px]/[22px] font-medium">{current?.name}</h2>
        <p className="m-0 text-[12.5px]/[18px] text-mute">{current?.subtitle}</p>
      </div>
      <div key={tab} className="no-scrollbar fade-b flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pt-[18px] pb-10 phone:px-4 phone:pt-4">
        <div className="flex flex-col gap-9"><Tab tab={tab} opened={opened} /></div>
      </div>
    </>}
  </AppWindow>
}

function Tab({ tab, opened }: { tab: string; opened: string | null }) {
  switch (tab) {
    case 'admin': return <AdminSettings githubRow={<GitHubRow />} githubDialog={(extra) => <GitHubDialogs opened={opened} extra={extra} />} />
    case 'computers': return <ComputersSettings />
    case 'phone': return <PhoneSettings />
    case 'models': return <ModelsSettings />
    case 'apps': return <AppsSettings />
    case 'updates': return <UpdatesSettings />
    case 'people': return <PeopleSettings />
    default: return <GeneralSettings />
  }
}
