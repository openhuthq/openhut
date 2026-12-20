import { grantList } from '@/lib/grant-list'
import { PageHeader, DesktopNav } from '@/components/page-header'
import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import { SparklesIcon, AiMagicIcon, AiBrain01Icon, CheckListIcon, TaskEdit01Icon, Analytics01Icon, ArchiveIcon, ArchiveOffIcon, UnfoldMoreIcon, ArrowRight01Icon, BookOpen01Icon, Globe02Icon, CloudIcon, StarIcon, UserMultipleIcon, PinIcon, PinOffIcon, Delete02Icon, HistoryIcon, Key01Icon, Notification01Icon, NotificationOff01Icon, SecurityLockIcon, PlusSignIcon, Settings02Icon, WebhookIcon } from '@hugeicons/core-free-icons'
import type { Bot, Coder } from '@openhut/common/bots/bot.ts'
import type { BotPush } from '@openhut/common/team/push.ts'
import { usePushSettings, useUpdatePushSettings } from '@/lib/queries/push'
import type { BrandName } from '@/components/brand-icons'
import { useProviders } from '@/lib/queries/models'
import { BOT_BOX } from '@openhut/common/bots/box.ts'
import { DEVICE_ICONS } from '@/lib/computers'
import { useCloudUrl, usePushReady } from '@/lib/queries/setup'
import type { ChannelKind } from '@openhut/common/channels/channel.ts'
import { Button } from '@/components/ui/button'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { ConfirmDialog } from '@/components/confirm-button'
import { ErrorNote } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { WindowClose, Choice, Dot, I, InWindow, type Tone, MenuCard, PHONE_TABS, PILL, ROW_VALUE, Row, Rows, Section, Status, TINT } from '@/components/kit'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { botPath } from '@/config/paths'
import { AccessPicker } from '@/features/bots/components/access'
import { Face } from '@/components/bot-face'
import { afterPageChange, PhoneHeader, PushBack, PushList, PushPage, SheetClose } from '@/components/push-list'
import { MemoryEditor } from '@/features/bots/components/memory-dialog'
import { SceneLoading } from '@/components/empty-art'
import { EmptyState } from '@/components/empty-state'
import { KeysList } from '@/features/bots/components/secrets'
import { ActivityList } from '@/features/bots/components/activity-dialog'
import { SkillsBrowser, type Crumb, type SkillSelection } from '@/features/bots/components/skills-dialog'
import { DEFAULT_SOUL, soulOf } from '@openhut/common/bots/soul.ts'
import { EGGHEAD } from '@openhut/common/bots/profiles.ts'
import { useDeleteBot } from '@/features/bots/api/bots'
import { useChannels, useDeleteChannel } from '@/features/bots/api/channels'
import { useCreateGrant, useGrants } from '@/lib/queries/grants'
import { useUpdateBot } from '@/lib/queries/bots'
import { ORDER } from '@/features/bots/channels/channel-kinds'
import { useIsAdmin } from '@/lib/queries/people'
import { sizeOf, useComputers } from '@/lib/queries/computers'
import { ModelRows } from '@/features/bots/components/model-rows'
import { useConnections } from '@/lib/queries/connections'
import { byName, connectionBrand, integration, kindNote } from '@/config/catalog'
import { useRoutines } from '@/lib/queries/routines'
import { nextOf } from '@/lib/when'
import { useWebhooks } from '@/lib/queries/webhooks'
import { ago } from '@/lib/format'
import { Feedback } from '@/components/feedback'
import { ModelSetup, useModelSetup } from '@/lib/model-setup'
import { stepOf } from '@/lib/models'
import { navigate, open, useOpen } from '@/lib/router'
import { cn } from '@/lib/utils'
import { useMoreBelow } from '@/lib/more-below'
import { PHONE, useMedia } from '@/lib/media'

const SETUP_TABS = [
  { slug: 'general', name: 'General', icon: Settings02Icon, hue: 'text-hue-slate' },
  { slug: 'connections', name: 'Access', icon: SecurityLockIcon, hue: 'text-hue-red' },
  { slug: 'channels', name: 'Channels', icon: Notification01Icon, hue: 'text-hue-blue' },
  { slug: 'memory', name: 'Memory', icon: AiBrain01Icon, hue: 'text-hue-violet' },
  { slug: 'skills', name: 'Skills', icon: BookOpen01Icon, hue: 'text-hue-amber' },
  { slug: 'routines', name: 'Routines', icon: HistoryIcon, hue: 'text-hue-green' },
  { slug: 'webhooks', name: 'Webhooks', icon: WebhookIcon, hue: 'text-hue-sky' },
  { slug: 'keys', name: 'Vault', icon: Key01Icon, hue: 'text-hue-amber' },
  { slug: 'activity', name: 'Activity', icon: Analytics01Icon, hue: 'text-hue-blue' },
] as const

const LINE = 'flex h-[42px] w-full items-center gap-3 text-sm text-ink no-underline'
const PHONE_GROUP = 'flex flex-col phone:overflow-hidden phone:rounded-2xl phone:bg-card dark:phone:bg-raised/75 phone:[&>*+*]:relative phone:[&>*+*]:before:absolute phone:[&>*+*]:before:top-0 phone:[&>*+*]:before:right-0 phone:[&>*+*]:before:left-[58px] phone:[&>*+*]:before:h-px phone:[&>*+*]:before:bg-hair phone:[&>*]:h-auto phone:[&>*]:min-h-12 phone:[&>*]:px-3.5 phone:[&>*]:gap-4 phone:[&>*]:text-[16px]'
const VALUE = 'ml-auto inline-flex min-w-0 items-center gap-1.5 text-sm text-body'
const ICON_ACTION = 'grid size-8 phone:size-11 place-items-center rounded-lg p-0 text-mute hover:bg-hover hover:text-ink'
const KINDS: Record<ChannelKind, string> = { slack: 'Slack', discord: 'Discord', telegram: 'Telegram' }

export function SetupDialog({ bot, tab, onClose, children, skill }: { skill?: SkillSelection; bot: Bot; tab: string | undefined; onClose: () => void; children?: ReactNode }) {
  if (tab === 'runtime') tab = 'general'
  const current = SETUP_TABS.find((each) => each.slug === tab) ?? SETUP_TABS[0]
  const phone = useMedia(PHONE)
  const step = stepOf(useOpen())
  const setup = useModelSetup(step)
  const inlineProvider = !!step && step !== 'claude'
  const go = (detail?: string) => navigate(botPath({ botId: bot.id, dialog: 'setup', ...detail && { detail } }), true)
  if (phone) return <ModelSetup value={setup}><Dialog size="full" label={`Setup · ${bot.name}`} onClose={onClose} onEscape={inlineProvider ? () => open() : undefined} className="flex flex-col overflow-hidden"><SheetClose value={onClose}>
    <DialogTitle className="sr-only">{`Setup · ${bot.name}`}</DialogTitle>
    <div inert={inlineProvider} className="relative flex min-h-0 flex-1 flex-col overflow-clip">
      <PushList label="Setup" head={<><Face bot={bot} size={28} /><span className="truncate text-base font-semibold">{bot.name}</span></>} items={SETUP_TABS} onPick={go} />
      {tab === 'tasks' && <PushPage key="tasks" back="General" label="Work" onBack={() => go('general')}><div className="flex min-h-0 flex-1 flex-col px-4"><Body><TaskTools /></Body></div></PushPage>}
      {tab !== 'tasks' && tab && SETUP_TABS.some((each) => each.slug === tab) && <PushPage customHeader={current.slug !== 'general'} key={current.slug} back="Setup" label={current.name} onBack={() => go()}><div className="flex min-h-0 flex-1 flex-col px-4"><Pane bot={bot} tab={current.slug} skill={skill} /></div></PushPage>}
    </div>
    <InWindow value={current?.name ?? 'Setup'}><div className="absolute left-[env(safe-area-inset-left)] right-[env(safe-area-inset-right)] top-[env(safe-area-inset-top)] bottom-[calc(var(--kb)+var(--safe-bottom))] z-20 flex flex-col overflow-hidden bg-canvas empty:hidden">{children}</div></InWindow></SheetClose>
  </Dialog></ModelSetup>
  return <ModelSetup value={setup}><Dialog size="window" label={`Setup · ${bot.name}`} onClose={onClose} className="flex overflow-hidden phone:flex-col">
    <nav role="tablist" aria-orientation="vertical" aria-label="Setup" className={cn('no-scrollbar flex w-[220px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-hair bg-sidebar px-3 py-6', PHONE_TABS)}>
      <DialogTitle className="sr-only">{`Setup · ${bot.name}`}</DialogTitle>
      {SETUP_TABS.map(({ slug, name, icon, hue }) => <Button key={slug} type="button" variant="bare" role="tab" aria-selected={slug === current.slug}
        onClick={() => navigate(botPath({ botId: bot.id, dialog: 'setup', detail: slug }), true)}
        className="flex min-h-10 shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-ink hover:bg-hover focus-visible:underline aria-selected:bg-picked aria-selected:font-medium">
        <I icon={icon} size={20} className={hue} />{name}
      </Button>)}
    </nav>
    <section role="tabpanel" aria-label={current.name} className="relative flex min-h-0 min-w-0 flex-1 flex-col pt-[26px] pb-6 pl-[34px] phone:pt-4 phone:pl-4">
      <WindowClose onClose={onClose} />
      <Pane bot={bot} tab={current.slug} skill={skill} />
    </section>
    {children}
  </Dialog></ModelSetup>
}

function Pane({ bot, tab, skill }: { skill?: SkillSelection; bot: Bot; tab: typeof SETUP_TABS[number]['slug'] }) {
  switch (tab) {
    case 'connections': return <ConnectionsPane bot={bot} />
    case 'channels': return <ChannelsPane bot={bot} />
    case 'memory': return <MemoryPane bot={bot} />
    case 'skills': return <SkillsPane bot={bot} skill={skill} />
    case 'routines': return <RoutinesPane bot={bot} />
    case 'webhooks': return <WebhooksPane bot={bot} />
    case 'keys': return <><Head title="Vault" subtitle={`Keys and secrets ${bot.name} uses`} /><Body><KeysList bot={bot} /></Body></>
    case 'activity': return <><Head title="Activity" subtitle={`What ${bot.name} did with your apps`} /><Body><ActivityList bot={bot} /></Body></>
    default: return <GeneralPane bot={bot} />
  }
}

function Head({ title, subtitle, count, action, crumb }: { title: string; subtitle?: string; count?: string; action?: ReactNode; crumb?: Crumb }) {
  const leave = useContext(PushBack)
  if (leave) return <>
    <div data-subpage={crumb ? '' : undefined} className="-mx-4 shrink-0">
      <PhoneHeader back label={title} title={crumb?.label ?? title} action={crumb?.action ?? action} onClose={crumb?.onBack ?? leave} />
    </div>
    {!crumb && subtitle && <p className="mt-0 mb-2 shrink-0 text-[13px] text-mute wrap-anywhere">{subtitle}{count && <span className="inline-block whitespace-nowrap pl-1">· {count}</span>}</p>}
  </>
  return <div className="flex shrink-0 flex-col">
    {crumb
      ? <PageHeader title={crumb.label} className="min-h-8 pr-14 pl-0" leading={<DesktopNav back label={`Back to ${title}`} onClick={crumb.onBack} />} />
      : <h2 className="m-0 pr-14 text-[24px]/[32px] font-semibold">{title}</h2>}
    {subtitle && <p className="m-0 mt-1 pr-14 text-sm wrap-anywhere text-body">{subtitle}</p>}
    {count || action ? <div className="mt-[18px] mb-1.5 flex min-h-[26px] items-center pr-8 text-xs text-mute">{count}<span className="ml-auto flex gap-2">{action}</span></div> : <div className="h-[18px]" />}
  </div>
}

function Add({ label, onClick, disabled, item }: { item?: string; label: string; onClick: () => void; disabled?: boolean }) {
  return <Button type="button" data-setup-item={item} className={cn(PILL, 'gap-1', TINT, 'phone:mr-0')} disabled={disabled} onClick={onClick}><I icon={PlusSignIcon} size={14} className="phone:hidden" />{label}</Button>
}

function Body({ children }: { children: ReactNode }) {
  const { ref, more } = useMoreBelow<HTMLDivElement>()
  return <div ref={ref} className={cn('no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto pr-8 pb-2 phone:pr-0 phone:pb-6', more && 'fade-b')}>{children}</div>
}

function Go({ icon, label, value, to }: { icon: IconSvgElement; label: string; value?: ReactNode; to: string }) {
  return <Button type="button" data-setup-item={to} variant="bare" className={cn(LINE, 'shrink-0 rounded-md hover:bg-hover -mx-2.5 w-[calc(100%+20px)] px-2.5 phone:mx-0 phone:grid phone:h-auto phone:min-h-14 phone:w-full phone:grid-cols-[auto_minmax(0,1fr)] phone:gap-y-0.5 phone:px-0 phone:py-2')} onClick={() => open(to)}>
    <I icon={icon} size={15} className="text-mute" /><span className="min-w-0 truncate phone:whitespace-normal phone:wrap-anywhere">{label}</span>
    <span className={cn(VALUE, 'shrink-0 phone:col-start-2 phone:ml-0 phone:wrap-anywhere')}>{value}</span>
  </Button>
}

function GeneralPane({ bot }: { bot: Bot }) {
  const pin = useUpdateBot(bot.id)
  const access = useUpdateBot(bot.id)
  const browser = useUpdateBot(bot.id)
  const coders = useUpdateBot(bot.id)
  const archive = useUpdateBot(bot.id)
  const [tools, setTools] = useState(false)
  const phone = useMedia(PHONE)
  if (tools) return <><Head title="General" crumb={{ label: 'Work', onBack: () => setTools(false) }} /><Body><TaskTools /></Body></>
  return <>
    {!phone && <h2 className="sr-only">General</h2>}
    <Body>
      <div className="mb-4 flex items-center gap-3.5 pr-10 phone:pr-0">
        <Button type="button" variant="bare" aria-label="Edit name and face" disabled={!bot.canEdit} onClick={() => open('customize')} className="h-auto shrink-0 rounded-full p-0"><Face bot={bot} size={52} /></Button>
        <span className="flex min-w-0 flex-1 flex-col items-start">
          <Button type="button" variant="bare" disabled={!bot.canEdit} onClick={() => open('customize')} className="h-auto max-w-full truncate p-0 phone:h-11 phone:w-full text-base font-semibold text-ink">{bot.name}</Button>
          <Button type="button" variant="bare" disabled={!bot.canEdit} onClick={() => open('does')} className="h-auto max-w-full truncate p-0 phone:h-11 phone:w-full text-sm font-normal text-mute hover:text-ink">{bot.summary || 'Add what it does'}</Button>
        </span>
        <span className="flex shrink-0 items-center gap-0.5 phone:flex-col">
          {bot.canEdit && bot.profile !== EGGHEAD.profile && <Button type="button" variant="bare" aria-pressed={bot.featured} aria-label={bot.featured ? 'Unpin from the top of the sidebar' : 'Pin to the top of the sidebar'} title={bot.featured ? 'Pinned to the top of the sidebar' : 'Pin to the top of the sidebar'} className={ICON_ACTION} disabled={pin.isPending} onClick={() => pin.mutate({ featured: !bot.featured })}>
            <I icon={bot.featured ? PinOffIcon : PinIcon} size={16} />
          </Button>}
          {bot.canManage && bot.profile !== EGGHEAD.profile && <DeleteBot bot={bot} />}
        </span>
      </div>
      <Feedback error={pin.error} message="Couldn’t change the pin. Try again." />
      <Group title="Basics">
        <ModelRows bot={bot} className={GROW} lead={<Tile hue="text-hue-violet" icon={AiMagicIcon} />} />
        <AccessPicker owner={bot.owner ?? bot.ownerId} value={{ shared: bot.shared, people: bot.people }} title="Who can use it" className={cn(GROW, 'data-disabled:hover:bg-transparent')} disabled={!bot.canManage} lead={<Tile hue="text-hue-amber" icon={UserMultipleIcon} />}
          onChange={(value) => access.mutate(value)} />
        <Feedback className="px-3 py-2" error={access.error} message="Couldn’t change access. Check who can use this bot and try again." />
        <ComputerRow bot={bot} />
        <Button type="button" variant="bare" disabled={!bot.canEdit} className={cn(GROW, 'hover:bg-hover')} onClick={() => open('does:soul')}>
          <Tile hue="text-hue-red" icon={SparklesIcon} /><Two title="Soul" note="Who it is and how it sounds, in every chat" /><span className={VALUE}>{soulOf(bot.soul).trim() === DEFAULT_SOUL ? 'Default' : 'Custom'}<I icon={ArrowRight01Icon} size={12} className="shrink-0 text-mute" /></span>
        </Button>
        <PushRow bot={bot} />
      </Group>
      <Group title="Capabilities" note={`Running code is always on. Turn on what else ${bot.name} may use.`}>
        <label className={GROW}><Tile hue="text-hue-sky" icon={Globe02Icon} /><Two title="Browser" note={bot.computer ? 'Needs OpenHut Cloud' : 'A real Chrome it drives, and you can take over'} />
          <Switch className="ml-auto" checked={bot.browser && !bot.computer} aria-label="Browser" disabled={!bot.canEdit || !!bot.computer || browser.isPending} onCheckedChange={() => browser.mutate({ browser: !bot.browser })} /></label>
        <Feedback className="px-3 py-2" error={browser.error} message="Couldn’t change browser access. Try again." />
        <CoderRows bot={bot} onChange={(selected) => coders.mutate({ coders: selected })} />
        <Feedback className="px-3 py-2" error={coders.error} message="Couldn’t save coding tools. Choose them again." />
      </Group>
      <Group title="Threads">
        <ArchiveRow bot={bot} disabled={!bot.canEdit || archive.isPending} onPick={(autoArchiveDays) => archive.mutate({ autoArchiveDays })} />
        <Feedback className="px-3 py-2" error={archive.error} message="Couldn’t save when to settle threads. Choose a time again." />
        <Button type="button" variant="bare" className={cn(GROW, 'hover:bg-hover')} onClick={() => phone ? navigate(botPath({ botId: bot.id, dialog: 'setup', detail: 'tasks' }), true) : setTools(true)}>
          <Tile hue="text-hue-green" icon={CheckListIcon} />Work<span className={VALUE}>{TASK_TOOLS.length} tools<I icon={ArrowRight01Icon} size={12} className="shrink-0 text-mute" /></span>
        </Button>
      </Group>
    </Body>
  </>
}

const GROW = 'flex min-h-12 w-full items-center gap-3 rounded-none border-0 bg-transparent px-3 py-1.5 text-left text-sm font-normal whitespace-nowrap text-ink no-underline'

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return <section className="mt-5 first-of-type:mt-0">
    <h3 className="m-0 text-[13px] font-semibold text-ink">{title}</h3>
    {note && <p className="m-0 mt-0.5 text-xs text-mute">{note}</p>}
    <div className="mt-2 flex flex-col overflow-hidden rounded-xl border border-hair bg-card [&>*+*]:border-t [&>*+*]:border-hair">{children}</div>
  </section>
}

function Tile({ hue, icon, children }: { hue: string; icon?: IconSvgElement; children?: ReactNode }) {
  return <span className={cn('grid size-[18px] shrink-0 place-items-center', hue)}>{icon ? <I icon={icon} size={17} /> : children}</span>
}

function Two({ title, note }: { title: string; note: string }) {
  return <span className="grid min-w-0 gap-0.5"><span className="truncate">{title}</span><span className="truncate text-xs text-mute">{note}</span></span>
}

function ComputerRow({ bot }: { bot: Bot }) {
  const cloud = !!useCloudUrl()
  const admin = useIsAdmin()
  const computers = useComputers().data
  const move = useUpdateBot(bot.id)
  const mine = bot.computer && computers?.find(({ id }) => id === bot.computer?.id)
  const memory = (bot.browser ? BOT_BOX.computerMemoryMib : BOT_BOX.memoryMib) / 1024
  const hosted = [`${BOT_BOX.cpus} vCPU`, `${memory} GB`, ...bot.browser ? ['Chrome'] : []]
  const chips = bot.computer ? [...mine ? sizeOf(mine) : [], 'No credits used'] : hosted
  const here = cloud ? 'OpenHut Cloud' : 'This server'
  const [tone, word]: [Tone, string] = bot.asleep ? ['off', 'Asleep'] : bot.health === 'starting' ? ['wait', 'Starting'] : bot.health === 'answering' ? ['on', 'Awake'] : ['bad', 'Not answering']
  const pick = (computerId: string | null) => { if (computerId !== (bot.computer?.id ?? null)) move.mutate({ computerId }) }
  return <>
    <div className={cn(GROW, 'py-2')}><Tile hue="text-hue-teal" icon={cloud && !bot.computer ? CloudIcon : DEVICE_ICONS.server} />
      <span className="grid min-w-0 flex-1 gap-1"><span className="truncate text-sm text-ink">{bot.computer?.name ?? here}</span>
        <span className="flex flex-wrap gap-1.5">{chips.map((chip) => <span key={chip} className="rounded-md bg-hover px-1.5 py-px text-xs text-body">{chip}</span>)}</span></span>
      {!bot.computer && <span className="flex items-center gap-1.5 text-sm text-body"><Dot tone={tone} />{word}</span>}
      {cloud && admin && <DropdownMenu>
        <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="sm" disabled={move.isPending} />}>{move.isPending ? 'Moving…' : 'Change'}</DropdownMenuTrigger>
        <MenuCard label="Computer" row>
          {computers?.map((each) => <Choice key={each.id} name={each.name} detail={sizeOf(each).join(' · ')} selected={each.id === bot.computer?.id} onClick={() => pick(each.id)} />)}
          <Choice name="OpenHut Cloud" detail="Uses credits" selected={!bot.computer} onClick={() => pick(null)} />
          <Choice name="Connect a computer…" onClick={() => navigate('/settings/computers?open=connect')} />
        </MenuCard>
      </DropdownMenu>}
    </div>
    {cloud && admin && <p className="m-0 px-3 py-2 text-xs text-mute">If you move it, files stay on the old computer. Browser needs OpenHut Cloud.</p>}
    {move.error && <p role="alert" className="m-0 px-3 py-2 text-[13px] text-fail">{move.error.message}</p>}
  </>
}

const CODER_ROWS = [
  { id: 'claude', name: 'Claude Code', line: 'Steers Claude Code on your Claude seat', plan: 'Claude', glyph: 'anthropic', tint: '[&_path]:fill-[#d97757]!' },
  { id: 'codex', name: 'Codex', line: 'Steers Codex on your ChatGPT plan, and makes images', plan: 'ChatGPT', glyph: 'openai', tint: '' },
  { id: 'gemini', name: 'Gemini', line: 'Steers Google’s Gemini CLI on your Google AI plan', plan: 'Google AI', glyph: 'gemini', tint: '' },
] as const satisfies readonly { id: Coder; name: string; line: string; plan: string; glyph: BrandName; tint: string }[]

// Order is preference: the first coder in bot.coders is the one it reaches for first.
function CoderRows({ bot, onChange }: { bot: Bot; onChange: (coders: Coder[]) => void }) {
  const providers = useProviders().data
  const on = bot.coders
  const toggle = (id: Coder) => onChange(on.includes(id) ? on.filter((each) => each !== id) : [...on, id])
  const preferred = CODER_ROWS.find(({ id }) => id === on[0])
  return <>
    {CODER_ROWS.map((one) => {
      const missing = providers?.find(({ id }) => id === one.id)?.connected === false
      return <label key={one.id} className={GROW}><Tile hue={one.tint}><Glyph name={one.glyph} size={16} /></Tile><Two title={one.name} note={missing ? `Connect ${one.plan} in Settings › Models to use it` : one.line} />
        <Switch className="ml-auto" checked={on.includes(one.id)} aria-label={one.name} disabled={!bot.canManage} onCheckedChange={() => toggle(one.id)} /></label>
    })}
    {on.length > 1 && preferred && <DropdownMenu>
      <DropdownMenuTrigger className={cn(GROW, 'hover:bg-hover')} disabled={!bot.canManage}>
        <Tile hue="text-hue-slate" icon={StarIcon} /><span className="shrink-0">Preferred for code</span>
        <span className={ROW_VALUE}><Glyph name={preferred.glyph} size={13} /><span className="truncate">{preferred.name}</span><I icon={UnfoldMoreIcon} size={12} className="text-mute" /></span>
      </DropdownMenuTrigger>
      <MenuCard label="Preferred for code" row>
        {CODER_ROWS.map((one) => <Choice key={one.id} icon={<Glyph name={one.glyph} size={14} />} name={one.name} selected={on[0] === one.id} onClick={() => onChange([one.id, ...on.filter((each) => each !== one.id)])} />)}
      </MenuCard>
    </DropdownMenu>}
  </>
}

const TASK_TOOLS: { icon: IconSvgElement; name: string; line: string }[] = [
  { icon: TaskEdit01Icon, name: 'Update progress', line: 'Sets a thread’s status and steps, and links a pull request' },
  { icon: CheckListIcon, name: 'Check the team’s work', line: 'Sees what’s open before starting' },
]

function TaskTools() {
  return <div className="flex flex-col">
    {TASK_TOOLS.map((tool) => <div key={tool.name} className="flex min-h-[52px] items-center gap-3">
      <I icon={tool.icon} size={15} className="shrink-0 text-mute" />
      <span className="grid min-w-0 flex-1"><span className="truncate text-sm text-ink">{tool.name}</span><span className="truncate text-xs text-mute">{tool.line}</span></span>
    </div>)}
  </div>
}

const ARCHIVE_AFTER = [1, 3, 7, null] as const

function archiveWord(days: number | null) {
  if (days === null) return 'Never'
  return days === 1 ? 'After 1 day' : `After ${days} days`
}

const PUSH_WORD: Record<BotPush | 'default', string> = { default: 'As in my settings', mine: 'Only replies to me', off: 'Off' }

function PushRow({ bot }: { bot: Bot }) {
  const ready = usePushReady()
  const settings = usePushSettings()
  const update = useUpdatePushSettings()
  if (!ready || !settings.data) return null
  const value = settings.data.agents[bot.id] ?? 'default'
  return <>
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(GROW, 'hover:bg-hover')} disabled={update.isPending}>
        <Tile hue="text-hue-blue" icon={Notification01Icon} /><Two title="Notifications" note="Pushes to your phone, just for you" />
        <span className={ROW_VALUE}><span className="truncate">{PUSH_WORD[value]}</span><I icon={UnfoldMoreIcon} size={12} className="text-mute" /></span>
      </DropdownMenuTrigger>
      <MenuCard label="Notifications" row>
        {(['default', 'mine', 'off'] as const).map((mode) => <Choice key={mode} icon={<I icon={mode === 'off' ? NotificationOff01Icon : Notification01Icon} />} name={PUSH_WORD[mode]}
          selected={value === mode} onClick={() => update.mutate({ agents: { [bot.id]: mode === 'default' ? null : mode } })} />)}
      </MenuCard>
    </DropdownMenu>
    <Feedback className="px-3 py-2" error={update.error} message="Couldn’t save notifications. Choose again." />
  </>
}

function ArchiveRow({ bot, disabled, onPick }: { bot: Bot; disabled: boolean; onPick: (days: number | null) => void }) {
  return <DropdownMenu>
    <DropdownMenuTrigger className={cn(GROW, 'hover:bg-hover')} disabled={disabled}>
      <Tile hue="text-hue-slate" icon={ArchiveIcon} /><span className="shrink-0">Settle finished threads</span>
      <span className={ROW_VALUE}><span className="truncate">{archiveWord(bot.autoArchiveDays)}</span><I icon={UnfoldMoreIcon} size={12} className="text-mute" /></span>
    </DropdownMenuTrigger>
    <MenuCard label="Settle finished threads" row>
      {ARCHIVE_AFTER.map((days) => <Choice key={days ?? 'never'} icon={<I icon={days === null ? ArchiveOffIcon : ArchiveIcon} />} name={archiveWord(days)}
        selected={bot.autoArchiveDays === days} onClick={() => onPick(days)} />)}
    </MenuCard>
  </DropdownMenu>
}

function DeleteBot({ bot }: { bot: Bot }) {
  const deleteBot = useDeleteBot(bot.id)
  const [confirming, setConfirming] = useState(false)
  return <>
    <Button type="button" variant="bare" aria-label={`Delete ${bot.name}`} title="Delete" className={ICON_ACTION} onClick={() => setConfirming(true)}><I icon={Delete02Icon} size={16} className="text-fail" /></Button>
    <ConfirmDialog open={confirming} onOpenChange={setConfirming} question={`Delete ${bot.name}?`} detail="Its chats, memory and skills go with it." action="Delete" failure="Couldn’t delete this bot. Check the bot list and try again." onConfirm={() => deleteBot.mutateAsync()} />
  </>
}

function ConnectionsPane({ bot }: { bot: Bot }) {
  const connections = useConnections()
  const grants = useGrants({ agentId: bot.id })
  const createGrant = useCreateGrant()
  const all = byName(connections.data ?? [], (each) => each.name)
  const access = grantList({ ...connections, data: connections.data && all }, grants, bot.canEdit)
  const { used, other, writable } = access.state === 'ready' ? access : { used: [], other: [], writable: false }
  const row = (connection: (typeof all)[number], action: ReactNode) => <Row key={connection.id} icon={<Glyph name={connectionBrand(connection)} size={22} />} title={connection.name} note={integration(connection.kind)?.short ?? kindNote(connection)}>{action}</Row>
  return <>
    <Head title="Access" subtitle={`The apps ${bot.name} uses, and what it may do in each`} />
    <Body>
      {access.state === 'error' && <>
        <ErrorNote message={(connections.error ?? grants.error)?.message} />
        <Button type="button" variant="secondary" disabled={connections.isFetching || grants.isFetching} onClick={() => { void connections.refetch(); void grants.refetch() }}>Try again</Button>
      </>}
      {access.state === 'loading' && <SceneLoading />}
      {access.state === 'ready' && !all.length && <EmptyState art="connections" title="No apps yet" line={`Add Gmail, GitHub or a database, and ${bot.name} can use it.`} action={writable && <Button type="button" onClick={() => open('add-app')}>Add an app</Button>} />}
      {access.state === 'ready' && all.length > 0 && <div className="flex flex-col gap-7">
        <Section title={`${bot.name} uses`} action={<span className="font-normal text-mute">{used.length}</span>}>
          {used.length ? <Rows>{used.map((connection) => row(connection, <Button type="button" variant="ghost" className={cn(PILL, TINT)} disabled={!writable} onClick={() => open(`apps:${connection.id}`)}>Manage</Button>))}</Rows>
            : <p className="m-0 px-2.5 text-[13px] text-mute">{writable ? 'Nothing yet. Add one below.' : 'Nothing yet.'}</p>}
        </Section>
        {(other.length > 0 || bot.canEdit) && <Section title="Other team apps" action={writable && <Add label="New app" onClick={() => open('add-app')} />}>
          <Feedback error={createGrant.error} message={`Couldn’t add ${all.find((app) => app.id === createGrant.variables?.connectionId)?.name ?? 'the app'}. Check access and try again.`} />
          {other.length > 0 && <Rows>{other.map((connection) => row(connection, bot.canEdit && <Button type="button" variant="ghost" className={cn(PILL, TINT)} disabled={!writable || createGrant.isPending} onClick={() => createGrant.mutate({ botId: bot.id, connectionId: connection.id })}>Add</Button>))}</Rows>}
          <p className="m-0 px-2.5 text-[13px] text-mute">Apps are shared by the whole team. Manage them in <a href="/connections" className="text-ink underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center phone:text-action">Settings › Apps</a>.</p>
        </Section>}
      </div>}
    </Body>
  </>
}

function ChannelsPane({ bot }: { bot: Bot }) {
  const channels = useChannels(bot.id)
  const deleteChannel = useDeleteChannel()
  const [leaving, setLeaving] = useState<ChannelKind>()
  const gone = channels.data?.find((each) => each.kind === leaving)
  return <>
    <Head title="Channels" subtitle={`Where people talk to ${bot.name}`} count={channels.data ? countOf(channels.data.filter((each) => each.status === 'connected').length, 'connected', 'connected') : undefined} />
    <Body>
      <ErrorNote message={channels.error?.message} />
      <div className={PHONE_GROUP}>{ORDER.map((kind) => {
        const channel = channels.data?.find((each) => each.kind === kind)
        return <div key={kind} className={LINE}>
          <span className="phone:[&_svg]:size-7"><Glyph name={kind} size={18} /></span>
          {channel?.status === 'connected'
            ? <Button type="button" variant="bare" aria-label={`${KINDS[kind]} details`} className="flex min-w-0 flex-1 items-center gap-1.5 text-left phone:min-h-11" onClick={() => open(kind)}><span className="shrink-0">{KINDS[kind]}</span>{channel.account && <span className="truncate text-mute">· {channel.account}{kind === 'discord' ? ` · ${countOf(channel.allowed.length, 'channel', 'channels')}` : ''}</span>}</Button>
            : <span className="min-w-0 flex-1 truncate">{KINDS[kind]}</span>}
          {channel?.offline && <span title={channel.offline}><Status tone="bad">Offline</Status></span>}
          {channel?.outOfSync && <span title={channel.outOfSync}><Status tone="bad">Name out of sync</Status></span>}
          {channel?.status === 'connected' && <Switch checked aria-label={`Disconnect ${KINDS[kind]}`} disabled={!bot.canEdit} onCheckedChange={() => setLeaving(kind)} />}
          {channel?.status !== 'connected' && <Button type="button" variant="ghost" className={cn(PILL, TINT)} disabled={!bot.canEdit} onClick={() => open(kind)}>{channel ? 'Finish' : 'Connect'}</Button>}
        </div>
      })}</div>
    </Body>
    <ConfirmDialog open={!!gone} onOpenChange={(on) => !on && setLeaving(undefined)} question={`Disconnect ${leaving ? KINDS[leaving] : ''}?`} detail={`${bot.name} stops answering there. Connecting again takes new tokens.`} action="Disconnect"
      failure="Couldn’t disconnect this channel. Check the connection and try again." onConfirm={() => gone && deleteChannel.mutateAsync(gone)} />
  </>
}

function MemoryPane({ bot }: { bot: Bot }) {
  return <div className="flex min-h-0 flex-1 flex-col"><MemoryEditor bot={bot} head={(crumb, action, count) => <Head count={count} action={action} title="Memory" subtitle={`What ${bot.name} remembers`} crumb={crumb} />} /></div>
}

function SkillsPane({ bot, skill }: { skill?: SkillSelection; bot: Bot }) {
  return <div className="flex min-h-0 flex-1 flex-col"><SkillsBrowser key={bot.id} selection={skill} bot={bot} head={(crumb, count) => <Head count={count} title="Skills" subtitle={`What ${bot.name} knows how to do`} crumb={crumb} />} /></div>
}

// The parent stays mounted behind a phone detail. Labels can repeat or change.
function useSetupReturn(section: 'routines' | 'webhooks') {
  const phone = useMedia(PHONE)
  const opened = useOpen()
  const previous = useRef(opened)
  useLayoutEffect(() => {
    const saved = previous.current
    previous.current = opened
    if (!phone || opened || !saved || (saved !== section && !saved.startsWith(section + ':'))) return
    return afterPageChange(() => {
      const row = document.querySelector<HTMLElement>(`[data-push] [data-setup-item="${CSS.escape(saved)}"]`)
      row?.focus({ preventScroll: true })
      row?.scrollIntoView({ block: 'nearest' })
    })
  }, [phone, opened, section])
  return phone
}

function RoutinesPane({ bot }: { bot: Bot }) {
  useSetupReturn('routines')
  const routines = useRoutines(bot.id, bot.canEdit)
  const now = new Date()
  return <>
    <Head title="Routines" subtitle={`What ${bot.name} does on a schedule`} count={routines.data ? countOf(routines.data.length, 'routine', 'routines') : undefined} />
    <Body>
      <ErrorNote message={routines.error?.message} />
      {!routines.data && !routines.error && <SceneLoading />}
      {routines.data && !routines.data.length && <EmptyState art="routines" title="No routines yet" line={`Ask ${bot.name} to do something on a schedule, like every Monday morning.`} />}
      {routines.data?.map((routine) => {
        const failed = !routine.stopped && routine.last?.status === 'failed'
        const status = routine.stopped ? 'Stopped'
          : routine.last?.status === 'open' ? 'Running now'
          : failed ? 'Last run failed'
          : routine.nextRunAt ? nextOf({ at: new Date(routine.nextRunAt), now }) : 'Running now'
        return <Go key={routine.id} icon={HistoryIcon} label={routine.name} to={`routines:${routine.id}`}
          value={<span className={cn('text-[13px]', failed ? 'text-fail' : 'text-mute')}>{status}</span>} />
      })}
    </Body>
  </>
}

function WebhooksPane({ bot }: { bot: Bot }) {
  const phone = useSetupReturn('webhooks')
  const webhooks = useWebhooks(bot.id, bot.canEdit)
  const add = webhooks.data && <Add item="webhooks" label="Add webhook" onClick={() => open('webhooks')} />
  return <>
    <Head title="Webhooks" subtitle={`Apps that start a thread with ${bot.name}`} count={webhooks.data ? countOf(webhooks.data.length, 'webhook', 'webhooks') : undefined} action={add} />
    <Body>
      <ErrorNote message={webhooks.error?.message} />
      {!webhooks.data && !webhooks.error && <SceneLoading />}
      {webhooks.data && !webhooks.data.length && <EmptyState art="webhooks" title="No webhooks yet" line={`Another app can start a thread with ${bot.name}, like Stripe when a payment fails.`} />}
      {webhooks.data?.map((webhook) => <Go key={webhook.id} icon={WebhookIcon} label={webhook.name} to={phone ? `webhooks:${webhook.id}` : 'webhooks'}
        value={<span className="text-[13px] text-mute">{webhook.lastAt ? `Called ${ago(webhook.lastAt)} ago` : 'Not called yet'}</span>} />)}
    </Body>
  </>
}

function countOf(n: number, one: string, many: string) {
  if (!n) return undefined
  return n === 1 ? `1 ${one}` : `${n} ${many}`
}

