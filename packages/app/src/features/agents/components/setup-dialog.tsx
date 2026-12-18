import { PageHeader, DesktopNav } from '@/components/page-header'
import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import { SparklesIcon, AiMagicIcon, AiBrain01Icon, CheckListIcon, TaskEdit01Icon, Analytics01Icon, ArchiveIcon, ArchiveOffIcon, UnfoldMoreIcon, ArrowRight01Icon, BookOpen01Icon, Globe02Icon, CloudIcon, StarIcon, UserMultipleIcon, PinIcon, PinOffIcon, Delete02Icon, HistoryIcon, Key01Icon, Notification01Icon, NotificationOff01Icon, SecurityLockIcon, PlusSignIcon, Settings02Icon, WebhookIcon } from '@hugeicons/core-free-icons'
import type { Agent, Coder } from '@openhut/common/agents/agent.ts'
import type { AgentPush } from '@openhut/common/team/push.ts'
import { usePushSettings, useUpdatePushSettings } from '@/lib/queries/push'
import type { BrandName } from '@/components/brand-icons'
import { useProviders } from '@/lib/queries/models'
import { AGENT_BOX } from '@openhut/common/agents/box.ts'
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
import { agentPath } from '@/config/paths'
import { AccessPicker } from '@/features/agents/components/access'
import { Face } from '@/components/agent-face'
import { afterPageChange, PhoneHeader, PushBack, PushList, PushPage, SheetClose } from '@/components/push-list'
import { MemoryEditor } from '@/features/agents/components/memory-dialog'
import { SceneLoading } from '@/components/empty-art'
import { EmptyState } from '@/components/empty-state'
import { KeysList } from '@/features/agents/components/secrets'
import { ActivityList } from '@/features/agents/components/activity-dialog'
import { SkillsBrowser, type Crumb, type SkillSelection } from '@/features/agents/components/skills-dialog'
import { DEFAULT_SOUL, soulOf } from '@openhut/common/agents/soul.ts'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { useDeleteAgent } from '@/features/agents/api/agents'
import { useChannels, useDeleteChannel } from '@/features/agents/api/channels'
import { useCreateGrant, useGrants } from '@/lib/queries/grants'
import { useUpdateAgent } from '@/lib/queries/agents'
import { ORDER } from '@/features/agents/channels/channel-kinds'
import { useIsAdmin } from '@/lib/queries/people'
import { sizeOf, useComputers } from '@/lib/queries/computers'
import { ModelRows } from '@/features/agents/components/model-rows'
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

export function SetupDialog({ agent, tab, onClose, children, skill }: { skill?: SkillSelection; agent: Agent; tab: string | undefined; onClose: () => void; children?: ReactNode }) {
  if (tab === 'runtime') tab = 'general'
  const current = SETUP_TABS.find((each) => each.slug === tab) ?? SETUP_TABS[0]
  const phone = useMedia(PHONE)
  const step = stepOf(useOpen())
  const setup = useModelSetup(step)
  const inlineProvider = !!step && step !== 'claude'
  const go = (detail?: string) => navigate(agentPath({ agentId: agent.id, dialog: 'setup', ...detail && { detail } }), true)
  if (phone) return <ModelSetup value={setup}><Dialog size="full" label={`Setup · ${agent.name}`} onClose={onClose} onEscape={inlineProvider ? () => open() : undefined} className="flex flex-col overflow-hidden"><SheetClose value={onClose}>
    <DialogTitle className="sr-only">{`Setup · ${agent.name}`}</DialogTitle>
    <div inert={inlineProvider} className="relative flex min-h-0 flex-1 flex-col overflow-clip">
      <PushList label="Setup" head={<><Face agent={agent} size={28} /><span className="truncate text-base font-semibold">{agent.name}</span></>} items={SETUP_TABS} onPick={go} />
      {tab === 'tasks' && <PushPage key="tasks" back="General" label="Work" onBack={() => go('general')}><div className="flex min-h-0 flex-1 flex-col px-4"><Body><TaskTools /></Body></div></PushPage>}
      {tab !== 'tasks' && tab && SETUP_TABS.some((each) => each.slug === tab) && <PushPage customHeader={current.slug !== 'general'} key={current.slug} back="Setup" label={current.name} onBack={() => go()}><div className="flex min-h-0 flex-1 flex-col px-4"><Pane agent={agent} tab={current.slug} skill={skill} /></div></PushPage>}
    </div>
    <InWindow value={current?.name ?? 'Setup'}><div className="absolute left-[env(safe-area-inset-left)] right-[env(safe-area-inset-right)] top-[env(safe-area-inset-top)] bottom-[calc(var(--kb)+var(--safe-bottom))] z-20 flex flex-col overflow-hidden bg-canvas empty:hidden">{children}</div></InWindow></SheetClose>
  </Dialog></ModelSetup>
  return <ModelSetup value={setup}><Dialog size="window" label={`Setup · ${agent.name}`} onClose={onClose} className="flex overflow-hidden phone:flex-col">
    <nav role="tablist" aria-orientation="vertical" aria-label="Setup" className={cn('no-scrollbar flex w-[198px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r-[0.5px] border-hair px-3 py-4', PHONE_TABS)}>
      <DialogTitle className="sr-only">{`Setup · ${agent.name}`}</DialogTitle>
      {SETUP_TABS.map(({ slug, name, icon, hue }) => <Button key={slug} type="button" variant="bare" role="tab" aria-selected={slug === current.slug}
        onClick={() => navigate(agentPath({ agentId: agent.id, dialog: 'setup', detail: slug }), true)}
        className="flex shrink-0 items-center gap-[9px] rounded-lg px-[9px] py-[7px] text-[13px]/[18px] text-ink hover:bg-hover aria-selected:bg-picked">
        <I icon={icon} size={18} className={hue} />{name}
      </Button>)}
    </nav>
    <section role="tabpanel" aria-label={current.name} className="relative flex min-h-0 min-w-0 flex-1 flex-col pt-[26px] pb-6 pl-[34px] phone:pt-4 phone:pl-4">
      <WindowClose onClose={onClose} />
      <Pane agent={agent} tab={current.slug} skill={skill} />
    </section>
    {children}
  </Dialog></ModelSetup>
}

function Pane({ agent, tab, skill }: { skill?: SkillSelection; agent: Agent; tab: typeof SETUP_TABS[number]['slug'] }) {
  switch (tab) {
    case 'connections': return <ConnectionsPane agent={agent} />
    case 'channels': return <ChannelsPane agent={agent} />
    case 'memory': return <MemoryPane agent={agent} />
    case 'skills': return <SkillsPane agent={agent} skill={skill} />
    case 'routines': return <RoutinesPane agent={agent} />
    case 'webhooks': return <WebhooksPane agent={agent} />
    case 'keys': return <><Head title="Vault" subtitle={`Keys and secrets ${agent.name} uses`} /><Body><KeysList agent={agent} /></Body></>
    case 'activity': return <><Head title="Activity" subtitle={`What ${agent.name} did with your apps`} /><Body><ActivityList agent={agent} /></Body></>
    default: return <GeneralPane agent={agent} />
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
      : <h2 className="m-0 pr-14 text-base/[22px] font-medium">{title}</h2>}
    {subtitle && <p className="m-0 pr-14 text-[13px] text-mute">{subtitle}</p>}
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

function GeneralPane({ agent }: { agent: Agent }) {
  const pin = useUpdateAgent(agent.id)
  const access = useUpdateAgent(agent.id)
  const browser = useUpdateAgent(agent.id)
  const coders = useUpdateAgent(agent.id)
  const archive = useUpdateAgent(agent.id)
  const [tools, setTools] = useState(false)
  const phone = useMedia(PHONE)
  if (tools) return <><Head title="General" crumb={{ label: 'Work', onBack: () => setTools(false) }} /><Body><TaskTools /></Body></>
  return <>
    {!phone && <h2 className="sr-only">General</h2>}
    <Body>
      <div className="mb-4 flex items-center gap-3.5 pr-10 phone:pr-0">
        <Button type="button" variant="bare" aria-label="Edit name and face" disabled={!agent.canEdit} onClick={() => open('customize')} className="h-auto shrink-0 rounded-full p-0"><Face agent={agent} size={52} /></Button>
        <span className="flex min-w-0 flex-1 flex-col items-start">
          <Button type="button" variant="bare" disabled={!agent.canEdit} onClick={() => open('customize')} className="h-auto max-w-full truncate p-0 phone:h-11 phone:w-full text-base font-semibold text-ink">{agent.name}</Button>
          <Button type="button" variant="bare" disabled={!agent.canEdit} onClick={() => open('does')} className="h-auto max-w-full truncate p-0 phone:h-11 phone:w-full text-sm font-normal text-mute hover:text-ink">{agent.summary || 'Add what it does'}</Button>
        </span>
        <span className="flex shrink-0 items-center gap-0.5 phone:flex-col">
          {agent.canEdit && agent.profile !== EGGHEAD.profile && <Button type="button" variant="bare" aria-pressed={agent.featured} aria-label={agent.featured ? 'Unpin from the top of the sidebar' : 'Pin to the top of the sidebar'} title={agent.featured ? 'Pinned to the top of the sidebar' : 'Pin to the top of the sidebar'} className={ICON_ACTION} disabled={pin.isPending} onClick={() => pin.mutate({ featured: !agent.featured })}>
            <I icon={agent.featured ? PinOffIcon : PinIcon} size={16} />
          </Button>}
          {agent.canManage && agent.profile !== EGGHEAD.profile && <DeleteAgent agent={agent} />}
        </span>
      </div>
      <Feedback error={pin.error} message="Couldn’t change the pin. Try again." />
      <Group title="Basics">
        <ModelRows agent={agent} className={GROW} lead={<Tile hue="text-hue-violet" icon={AiMagicIcon} />} />
        <AccessPicker owner={agent.owner ?? agent.ownerId} value={{ shared: agent.shared, people: agent.people }} title="Who can use it" className={cn(GROW, 'data-disabled:hover:bg-transparent')} disabled={!agent.canManage} lead={<Tile hue="text-hue-amber" icon={UserMultipleIcon} />}
          onChange={(value) => access.mutate(value)} />
        <Feedback className="px-3 py-2" error={access.error} message="Couldn’t change access. Check who can use this agent and try again." />
        <ComputerRow agent={agent} />
        <Button type="button" variant="bare" disabled={!agent.canEdit} className={cn(GROW, 'hover:bg-hover')} onClick={() => open('does:soul')}>
          <Tile hue="text-hue-red" icon={SparklesIcon} /><Two title="Soul" note="Who it is and how it sounds, in every chat" /><span className={VALUE}>{soulOf(agent.soul).trim() === DEFAULT_SOUL ? 'Default' : 'Custom'}<I icon={ArrowRight01Icon} size={12} className="shrink-0 text-mute" /></span>
        </Button>
        <PushRow agent={agent} />
      </Group>
      <Group title="Capabilities" note={`Running code is always on. Turn on what else ${agent.name} may use.`}>
        <label className={GROW}><Tile hue="text-hue-sky" icon={Globe02Icon} /><Two title="Browser" note={agent.computer ? 'Needs OpenHut Cloud' : 'A real Chrome it drives, and you can take over'} />
          <Switch className="ml-auto" checked={agent.browser && !agent.computer} aria-label="Browser" disabled={!agent.canEdit || !!agent.computer || browser.isPending} onCheckedChange={() => browser.mutate({ browser: !agent.browser })} /></label>
        <Feedback className="px-3 py-2" error={browser.error} message="Couldn’t change browser access. Try again." />
        <CoderRows agent={agent} onChange={(selected) => coders.mutate({ coders: selected })} />
        <Feedback className="px-3 py-2" error={coders.error} message="Couldn’t save coding tools. Choose them again." />
      </Group>
      <Group title="Threads">
        <ArchiveRow agent={agent} disabled={!agent.canEdit || archive.isPending} onPick={(autoArchiveDays) => archive.mutate({ autoArchiveDays })} />
        <Feedback className="px-3 py-2" error={archive.error} message="Couldn’t save when to settle threads. Choose a time again." />
        <Button type="button" variant="bare" className={cn(GROW, 'hover:bg-hover')} onClick={() => phone ? navigate(agentPath({ agentId: agent.id, dialog: 'setup', detail: 'tasks' }), true) : setTools(true)}>
          <Tile hue="text-hue-green" icon={CheckListIcon} />Work<span className={VALUE}>{TASK_TOOLS.length} tools<I icon={ArrowRight01Icon} size={12} className="shrink-0 text-mute" /></span>
        </Button>
      </Group>
    </Body>
  </>
}

const GROW = 'flex min-h-[46px] w-full items-center gap-3 rounded-none border-0 bg-transparent px-3 py-1.5 text-left text-sm font-normal whitespace-nowrap text-ink no-underline'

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

function ComputerRow({ agent }: { agent: Agent }) {
  const cloud = !!useCloudUrl()
  const admin = useIsAdmin()
  const computers = useComputers().data
  const move = useUpdateAgent(agent.id)
  const mine = agent.computer && computers?.find(({ id }) => id === agent.computer?.id)
  const memory = (agent.browser ? AGENT_BOX.computerMemoryMib : AGENT_BOX.memoryMib) / 1024
  const hosted = [`${AGENT_BOX.cpus} vCPU`, `${memory} GB`, ...agent.browser ? ['Chrome'] : []]
  const chips = agent.computer ? [...mine ? sizeOf(mine) : [], 'No credits used'] : hosted
  const here = cloud ? 'OpenHut Cloud' : 'This server'
  const [tone, word]: [Tone, string] = agent.asleep ? ['off', 'Asleep'] : agent.health === 'starting' ? ['wait', 'Starting'] : agent.health === 'answering' ? ['on', 'Awake'] : ['bad', 'Not answering']
  const pick = (computerId: string | null) => { if (computerId !== (agent.computer?.id ?? null)) move.mutate({ computerId }) }
  return <>
    <div className={cn(GROW, 'py-2')}><Tile hue="text-hue-teal" icon={cloud && !agent.computer ? CloudIcon : DEVICE_ICONS.server} />
      <span className="grid min-w-0 flex-1 gap-1"><span className="truncate text-sm text-ink">{agent.computer?.name ?? here}</span>
        <span className="flex flex-wrap gap-1.5">{chips.map((chip) => <span key={chip} className="rounded-md bg-hover px-1.5 py-px text-xs text-body">{chip}</span>)}</span></span>
      {!agent.computer && <span className="flex items-center gap-1.5 text-sm text-body"><Dot tone={tone} />{word}</span>}
      {cloud && admin && <DropdownMenu>
        <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="sm" disabled={move.isPending} />}>{move.isPending ? 'Moving…' : 'Change'}</DropdownMenuTrigger>
        <MenuCard label="Computer" row>
          {computers?.map((each) => <Choice key={each.id} name={each.name} detail={sizeOf(each).join(' · ')} selected={each.id === agent.computer?.id} onClick={() => pick(each.id)} />)}
          <Choice name="OpenHut Cloud" detail="Uses credits" selected={!agent.computer} onClick={() => pick(null)} />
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

// Order is preference: the first coder in agent.coders is the one it reaches for first.
function CoderRows({ agent, onChange }: { agent: Agent; onChange: (coders: Coder[]) => void }) {
  const providers = useProviders().data
  const on = agent.coders
  const toggle = (id: Coder) => onChange(on.includes(id) ? on.filter((each) => each !== id) : [...on, id])
  const preferred = CODER_ROWS.find(({ id }) => id === on[0])
  return <>
    {CODER_ROWS.map((one) => {
      const missing = providers?.find(({ id }) => id === one.id)?.connected === false
      return <label key={one.id} className={GROW}><Tile hue={one.tint}><Glyph name={one.glyph} size={16} /></Tile><Two title={one.name} note={missing ? `Connect ${one.plan} in Settings › Models to use it` : one.line} />
        <Switch className="ml-auto" checked={on.includes(one.id)} aria-label={one.name} disabled={!agent.canManage} onCheckedChange={() => toggle(one.id)} /></label>
    })}
    {on.length > 1 && preferred && <DropdownMenu>
      <DropdownMenuTrigger className={cn(GROW, 'hover:bg-hover')} disabled={!agent.canManage}>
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

const PUSH_WORD: Record<AgentPush | 'default', string> = { default: 'As in my settings', mine: 'Only replies to me', off: 'Off' }

function PushRow({ agent }: { agent: Agent }) {
  const ready = usePushReady()
  const settings = usePushSettings()
  const update = useUpdatePushSettings()
  if (!ready || !settings.data) return null
  const value = settings.data.agents[agent.id] ?? 'default'
  return <>
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(GROW, 'hover:bg-hover')} disabled={update.isPending}>
        <Tile hue="text-hue-blue" icon={Notification01Icon} /><Two title="Notifications" note="Pushes to your phone, just for you" />
        <span className={ROW_VALUE}><span className="truncate">{PUSH_WORD[value]}</span><I icon={UnfoldMoreIcon} size={12} className="text-mute" /></span>
      </DropdownMenuTrigger>
      <MenuCard label="Notifications" row>
        {(['default', 'mine', 'off'] as const).map((mode) => <Choice key={mode} icon={<I icon={mode === 'off' ? NotificationOff01Icon : Notification01Icon} />} name={PUSH_WORD[mode]}
          selected={value === mode} onClick={() => update.mutate({ agents: { [agent.id]: mode === 'default' ? null : mode } })} />)}
      </MenuCard>
    </DropdownMenu>
    <Feedback className="px-3 py-2" error={update.error} message="Couldn’t save notifications. Choose again." />
  </>
}

function ArchiveRow({ agent, disabled, onPick }: { agent: Agent; disabled: boolean; onPick: (days: number | null) => void }) {
  return <DropdownMenu>
    <DropdownMenuTrigger className={cn(GROW, 'hover:bg-hover')} disabled={disabled}>
      <Tile hue="text-hue-slate" icon={ArchiveIcon} /><span className="shrink-0">Settle finished threads</span>
      <span className={ROW_VALUE}><span className="truncate">{archiveWord(agent.autoArchiveDays)}</span><I icon={UnfoldMoreIcon} size={12} className="text-mute" /></span>
    </DropdownMenuTrigger>
    <MenuCard label="Settle finished threads" row>
      {ARCHIVE_AFTER.map((days) => <Choice key={days ?? 'never'} icon={<I icon={days === null ? ArchiveOffIcon : ArchiveIcon} />} name={archiveWord(days)}
        selected={agent.autoArchiveDays === days} onClick={() => onPick(days)} />)}
    </MenuCard>
  </DropdownMenu>
}

function DeleteAgent({ agent }: { agent: Agent }) {
  const deleteAgent = useDeleteAgent(agent.id)
  const [confirming, setConfirming] = useState(false)
  return <>
    <Button type="button" variant="bare" aria-label={`Delete ${agent.name}`} title="Delete" className={ICON_ACTION} onClick={() => setConfirming(true)}><I icon={Delete02Icon} size={16} className="text-fail" /></Button>
    <ConfirmDialog open={confirming} onOpenChange={setConfirming} question={`Delete ${agent.name}?`} detail="Its chats, memory and skills go with it." action="Delete" failure="Couldn’t delete this agent. Check the agent list and try again." onConfirm={() => deleteAgent.mutateAsync()} />
  </>
}

function ConnectionsPane({ agent }: { agent: Agent }) {
  const connections = useConnections()
  const grants = useGrants({ agentId: agent.id })
  const createGrant = useCreateGrant()
  const all = byName(connections.data ?? [], (each) => each.name)
  const used = all.filter((connection) => grants.data?.some((grant) => grant.connectionId === connection.id))
  const other = all.filter((connection) => !used.includes(connection))
  const row = (connection: (typeof all)[number], action: ReactNode) => <Row key={connection.id} icon={<Glyph name={connectionBrand(connection)} size={22} />} title={connection.name} note={integration(connection.kind)?.short ?? kindNote(connection)}>{action}</Row>
  return <>
    <Head title="Access" subtitle={`The apps ${agent.name} uses, and what it may do in each`} />
    <Body>
      <ErrorNote message={(connections.error ?? grants.error)?.message} />
      {!connections.data && !connections.error && <SceneLoading />}
      {connections.data && !connections.data.length && <EmptyState art="connections" title="No apps yet" line={`Add Gmail, GitHub or a database, and ${agent.name} can use it.`} action={agent.canEdit && <Button type="button" onClick={() => open('add-app')}>Add an app</Button>} />}
      {!!connections.data?.length && <div className="flex flex-col gap-7">
        <Section title={`${agent.name} uses`} action={<span className="font-normal text-mute">{used.length}</span>}>
          {used.length ? <Rows>{used.map((connection) => row(connection, <Button type="button" variant="ghost" className={cn(PILL, TINT)} onClick={() => open(`apps:${connection.id}`)}>Manage</Button>))}</Rows>
            : <p className="m-0 px-2.5 text-[13px] text-mute">Nothing yet. Add one below.</p>}
        </Section>
        {(other.length > 0 || agent.canEdit) && <Section title="Other team apps" action={agent.canEdit && <Add label="New app" onClick={() => open('add-app')} />}>
          <Feedback error={createGrant.error} message={`Couldn’t add ${all.find((app) => app.id === createGrant.variables?.connectionId)?.name ?? 'the app'}. Check access and try again.`} />
          {other.length > 0 && <Rows>{other.map((connection) => row(connection, agent.canEdit && <Button type="button" variant="ghost" className={cn(PILL, TINT)} disabled={createGrant.isPending} onClick={() => createGrant.mutate({ agentId: agent.id, connectionId: connection.id })}>Add</Button>))}</Rows>}
          <p className="m-0 px-2.5 text-[13px] text-mute">Apps are shared by the whole team. Manage them in <a href="/connections" className="text-ink underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center phone:text-action">Settings › Apps</a>.</p>
        </Section>}
      </div>}
    </Body>
  </>
}

function ChannelsPane({ agent }: { agent: Agent }) {
  const channels = useChannels(agent.id)
  const deleteChannel = useDeleteChannel()
  const [leaving, setLeaving] = useState<ChannelKind>()
  const gone = channels.data?.find((each) => each.kind === leaving)
  return <>
    <Head title="Channels" subtitle={`Where people talk to ${agent.name}`} count={channels.data ? countOf(channels.data.filter((each) => each.status === 'connected').length, 'connected', 'connected') : undefined} />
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
          {channel?.status === 'connected' && <Switch checked aria-label={`Disconnect ${KINDS[kind]}`} disabled={!agent.canEdit} onCheckedChange={() => setLeaving(kind)} />}
          {channel?.status !== 'connected' && <Button type="button" variant="ghost" className={cn(PILL, TINT)} disabled={!agent.canEdit} onClick={() => open(kind)}>{channel ? 'Finish' : 'Connect'}</Button>}
        </div>
      })}</div>
    </Body>
    <ConfirmDialog open={!!gone} onOpenChange={(on) => !on && setLeaving(undefined)} question={`Disconnect ${leaving ? KINDS[leaving] : ''}?`} detail={`${agent.name} stops answering there. Connecting again takes new tokens.`} action="Disconnect"
      failure="Couldn’t disconnect this channel. Check the connection and try again." onConfirm={() => gone && deleteChannel.mutateAsync(gone)} />
  </>
}

function MemoryPane({ agent }: { agent: Agent }) {
  return <div className="flex min-h-0 flex-1 flex-col"><MemoryEditor agent={agent} head={(crumb, action, count) => <Head count={count} action={action} title="Memory" subtitle={`What ${agent.name} remembers`} crumb={crumb} />} /></div>
}

function SkillsPane({ agent, skill }: { skill?: SkillSelection; agent: Agent }) {
  return <div className="flex min-h-0 flex-1 flex-col"><SkillsBrowser key={agent.id} selection={skill} agent={agent} head={(crumb, count) => <Head count={count} title="Skills" subtitle={`What ${agent.name} knows how to do`} crumb={crumb} />} /></div>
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

function RoutinesPane({ agent }: { agent: Agent }) {
  useSetupReturn('routines')
  const routines = useRoutines(agent.id, agent.canEdit)
  const now = new Date()
  return <>
    <Head title="Routines" subtitle={`What ${agent.name} does on a schedule`} count={routines.data ? countOf(routines.data.length, 'routine', 'routines') : undefined} />
    <Body>
      <ErrorNote message={routines.error?.message} />
      {!routines.data && !routines.error && <SceneLoading />}
      {routines.data && !routines.data.length && <EmptyState art="routines" title="No routines yet" line={`Ask ${agent.name} to do something on a schedule, like every Monday morning.`} />}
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

function WebhooksPane({ agent }: { agent: Agent }) {
  const phone = useSetupReturn('webhooks')
  const webhooks = useWebhooks(agent.id, agent.canEdit)
  const add = webhooks.data && <Add item="webhooks" label="Add webhook" onClick={() => open('webhooks')} />
  return <>
    <Head title="Webhooks" subtitle={`Apps that start a thread with ${agent.name}`} count={webhooks.data ? countOf(webhooks.data.length, 'webhook', 'webhooks') : undefined} action={add} />
    <Body>
      <ErrorNote message={webhooks.error?.message} />
      {!webhooks.data && !webhooks.error && <SceneLoading />}
      {webhooks.data && !webhooks.data.length && <EmptyState art="webhooks" title="No webhooks yet" line={`Another app can start a thread with ${agent.name}, like Stripe when a payment fails.`} />}
      {webhooks.data?.map((webhook) => <Go key={webhook.id} icon={WebhookIcon} label={webhook.name} to={phone ? `webhooks:${webhook.id}` : 'webhooks'}
        value={<span className="text-[13px] text-mute">{webhook.lastAt ? `Called ${ago(webhook.lastAt)} ago` : 'Not called yet'}</span>} />)}
    </Body>
  </>
}

function countOf(n: number, one: string, many: string) {
  if (!n) return undefined
  return n === 1 ? `1 ${one}` : `${n} ${many}`
}

