import { useState, type ReactNode } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import { SparklesIcon, AiMagicIcon, AiBrain01Icon, CheckListIcon, TaskEdit01Icon, Analytics01Icon, ArchiveIcon, ArchiveOffIcon, UnfoldMoreIcon, ArrowRight01Icon, BookOpen01Icon, Globe02Icon, CloudIcon, StarIcon, UserMultipleIcon, PinIcon, PinOffIcon, Delete02Icon, Cancel01Icon, HistoryIcon, Key01Icon, Notification01Icon, SecurityLockIcon, PlusSignIcon, Settings02Icon, WebhookIcon } from '@hugeicons/core-free-icons'
import type { Agent, Coder } from '@openhut/common/agents/agent.ts'
import type { BrandName } from '@/components/brand-icons'
import { useProviders } from '@/lib/queries/models'
import { AGENT_BOX } from '@openhut/common/agents/box.ts'
import { DEVICE_ICONS } from '@/lib/computers'
import { useCloudUrl } from '@/lib/queries/setup'
import type { ChannelKind } from '@openhut/common/channels/channel.ts'
import { Button } from '@/components/ui/button'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { ConfirmDialog } from '@/components/confirm-button'
import { ErrorNote } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { Choice, Dot, I, InWindow, type Tone, MenuCard, PHONE_TABS, PILL, ROW_VALUE, Row, Rows, Section, Status, TINT } from '@/components/kit'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { agentPath } from '@/config/paths'
import { AccessPicker } from '@/features/agents/components/access'
import { Face } from '@/components/agent-face'
import { PushList, PushPage, SheetClose } from '@/components/push-list'
import { MemoryEditor } from '@/features/agents/components/memory-dialog'
import { SceneLoading } from '@/components/empty-art'
import { EmptyState } from '@/components/empty-state'
import { KeysList } from '@/features/agents/components/secrets'
import { ActivityList } from '@/features/agents/components/activity-dialog'
import { SkillsBrowser, type Crumb } from '@/features/agents/components/skills-dialog'
import { DEFAULT_SOUL, soulOf } from '@openhut/common/agents/soul.ts'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { useDeleteAgent } from '@/features/agents/api/agents'
import { useChannels, useDeleteChannel } from '@/features/agents/api/channels'
import { useCreateGrant, useGrants } from '@/lib/queries/grants'
import { useUpdateAgent } from '@/lib/queries/agents'
import { ORDER } from '@/features/agents/channels/channel-kinds'
import { ModelRows } from '@/features/agents/components/model-rows'
import { useConnections } from '@/lib/queries/connections'
import { byName, connectionBrand, integration, kindNote } from '@/config/catalog'
import { useRoutines } from '@/lib/queries/routines'
import { nextOf } from '@/lib/when'
import { useWebhooks } from '@/lib/queries/webhooks'
import { ago } from '@/lib/format'
import { navigate, open } from '@/lib/router'
import { toastError } from '@/lib/toast'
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
const ICON_ACTION = 'grid size-8 place-items-center rounded-lg p-0 text-mute hover:bg-hover hover:text-ink'
const KINDS: Record<ChannelKind, string> = { slack: 'Slack', discord: 'Discord', telegram: 'Telegram' }

export function SetupDialog({ agent, tab, onClose, children }: { agent: Agent; tab: string | undefined; onClose: () => void; children?: ReactNode }) {
  if (tab === 'runtime') tab = 'general'
  const current = SETUP_TABS.find((each) => each.slug === tab) ?? SETUP_TABS[0]
  const phone = useMedia(PHONE)
  const go = (detail?: string) => navigate(agentPath({ agentId: agent.id, dialog: 'setup', ...detail && { detail } }), true)
  if (phone) return <Dialog size="window" label={`Setup · ${agent.name}`} onClose={onClose} className="flex flex-col overflow-hidden bg-sidebar"><SheetClose value={onClose}>
    <DialogTitle className="sr-only">{`Setup · ${agent.name}`}</DialogTitle>
    {tab === 'tasks' && <PushPage key="tasks" back="General" label="Work" onBack={() => go('general')}><div className="flex min-h-0 flex-1 flex-col px-4"><Body><TaskTools /></Body></div></PushPage>}
    {tab !== 'tasks' && (tab && SETUP_TABS.some((each) => each.slug === tab)
      ? <PushPage key={current.slug} back="Setup" label={current.name} onBack={() => go()}><div className="flex min-h-0 flex-1 flex-col px-4"><Pane agent={agent} tab={current.slug} /></div></PushPage>
      : <PushList head={<><Face agent={agent} size={44} /><span className="truncate text-base font-semibold">{agent.name}</span></>} items={SETUP_TABS} onPick={go} />)}
    <InWindow value={current?.name ?? 'Setup'}><div className="absolute inset-x-0 top-3 bottom-0 z-20 flex flex-col overflow-hidden bg-sidebar empty:hidden">{children}</div></InWindow></SheetClose>
  </Dialog>
  return <Dialog size="window" label={`Setup · ${agent.name}`} onClose={onClose} className="flex overflow-hidden phone:flex-col phone:bg-sidebar">
    <nav role="tablist" aria-orientation="vertical" aria-label="Setup" className={cn('no-scrollbar flex w-[198px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r-[0.5px] border-hair px-3 py-4', PHONE_TABS)}>
      <DialogTitle className="sr-only">{`Setup · ${agent.name}`}</DialogTitle>
      {SETUP_TABS.map(({ slug, name, icon, hue }) => <Button key={slug} type="button" variant="bare" role="tab" aria-selected={slug === current.slug}
        onClick={() => navigate(agentPath({ agentId: agent.id, dialog: 'setup', detail: slug }), true)}
        className="flex shrink-0 items-center gap-[9px] rounded-lg px-[9px] py-[7px] text-[13px]/[18px] text-ink hover:bg-hover aria-selected:bg-picked">
        <I icon={icon} size={18} className={hue} />{name}
      </Button>)}
    </nav>
    <section role="tabpanel" aria-label={current.name} className="relative flex min-h-0 min-w-0 flex-1 flex-col pt-[26px] pb-6 pl-[34px] phone:pt-4 phone:pl-4">
      <Button variant="ghost" type="button" size="icon" aria-label="Close" title="Close (Esc)" className="absolute top-2.5 right-2.5 z-10 phone:hidden" onClick={onClose}><I icon={Cancel01Icon} size={16} /></Button>
      <Pane agent={agent} tab={current.slug} />
    </section>
    {children}
  </Dialog>
}

function Pane({ agent, tab }: { agent: Agent; tab: typeof SETUP_TABS[number]['slug'] }) {
  switch (tab) {
    case 'connections': return <ConnectionsPane agent={agent} />
    case 'channels': return <ChannelsPane agent={agent} />
    case 'memory': return <MemoryPane agent={agent} />
    case 'skills': return <SkillsPane agent={agent} />
    case 'routines': return <RoutinesPane agent={agent} />
    case 'webhooks': return <WebhooksPane agent={agent} />
    case 'keys': return <><Head title="Vault" subtitle={`Keys and secrets ${agent.name} uses`} /><Body><KeysList agent={agent} /></Body></>
    case 'activity': return <><Head title="Activity" subtitle={`What ${agent.name} did with your apps`} /><Body><ActivityList agent={agent} /></Body></>
    default: return <GeneralPane agent={agent} />
  }
}

function Head({ title, subtitle, count, action, crumb, bar }: { title: string; subtitle?: string; count?: string; action?: ReactNode; crumb?: Crumb; bar?: boolean }) {
  return <div className="flex shrink-0 flex-col">
    {crumb
      ? <h2 className="m-0 flex min-w-0 items-center gap-1.5 pr-[52px] text-base/[22px] font-medium phone:pr-0"><Button type="button" variant="bare" className="h-auto p-0 text-base font-medium text-mute hover:text-ink" onClick={crumb.onBack}>{title}</Button><I icon={ArrowRight01Icon} size={13} className="shrink-0 text-mute-2" /><span className="min-w-0 truncate">{crumb.label}</span></h2>
      : <h2 className="m-0 pr-[52px] text-base/[22px] font-medium phone:sr-only">{title}</h2>}
    {subtitle && <p className="m-0 pr-[52px] text-[13px] text-mute phone:pr-0">{subtitle}</p>}
    {bar || count || action ? <div className="mt-[18px] mb-1.5 flex min-h-[26px] items-center pr-8 text-xs text-mute phone:px-3.5 phone:text-[13px]">{count}<span className="ml-auto">{action}</span></div> : <div className="h-[18px]" />}
  </div>
}

function Add({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return <Button type="button" className={cn(PILL, 'gap-1', TINT)} disabled={disabled} onClick={onClick}><I icon={PlusSignIcon} size={14} />{label}</Button>
}

function Body({ children }: { children: ReactNode }) {
  const { ref, more } = useMoreBelow<HTMLDivElement>()
  return <div ref={ref} className={cn('no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto pr-8 pb-2 phone:pr-0 phone:pb-[calc(var(--safe-bottom)+24px)]', more && 'fade-b')}>{children}</div>
}

function Go({ icon, label, value, to, chevron = 'go' }: { icon: IconSvgElement; label: string; value?: ReactNode; to: string; chevron?: 'go' | 'none' }) {
  return <Button type="button" variant="bare" className={cn(LINE, 'rounded-md hover:bg-hover -mx-2.5 w-[calc(100%+20px)] px-2.5')} onClick={() => open(to)}>
    <I icon={icon} size={15} className="text-mute" /><span className="shrink-0">{label}</span>
    <span className={VALUE}>{value}{chevron === 'go' && <I icon={ArrowRight01Icon} size={12} className="shrink-0 text-mute" />}</span>
  </Button>
}

function GeneralPane({ agent }: { agent: Agent }) {
  const updateAgent = useUpdateAgent(agent.id)
  const change = (patch: Parameters<typeof updateAgent.mutate>[0]) => updateAgent.mutate(patch, { onError: toastError })
  const [tools, setTools] = useState(false)
  const phone = useMedia(PHONE)
  if (tools) return <><Head title="General" crumb={{ label: 'Work', onBack: () => setTools(false) }} /><Body><TaskTools /></Body></>
  return <>
    <h2 className="sr-only">General</h2>
    <Body>
      <div className="mb-4 flex items-center gap-3.5 pr-10 phone:pr-0">
        <Button type="button" variant="bare" aria-label="Edit name and face" disabled={!agent.canEdit} onClick={() => open('customize')} className="h-auto shrink-0 rounded-full p-0"><Face agent={agent} size={52} /></Button>
        <span className="flex min-w-0 flex-1 flex-col items-start">
          <Button type="button" variant="bare" disabled={!agent.canEdit} onClick={() => open('customize')} className="h-auto max-w-full truncate p-0 text-base font-semibold text-ink">{agent.name}</Button>
          <Button type="button" variant="bare" disabled={!agent.canEdit} onClick={() => open('does')} className="h-auto max-w-full truncate p-0 text-sm font-normal text-mute hover:text-ink">{agent.summary || 'Add what it does'}</Button>
        </span>
        <span className="flex shrink-0 items-center gap-0.5">
          {agent.canEdit && agent.profile !== EGGHEAD.profile && <Button type="button" variant="bare" aria-pressed={agent.featured} aria-label={agent.featured ? 'Unpin from the top of the sidebar' : 'Pin to the top of the sidebar'} title={agent.featured ? 'Pinned to the top of the sidebar' : 'Pin to the top of the sidebar'} className={ICON_ACTION} onClick={() => change({ featured: !agent.featured })}>
            <I icon={agent.featured ? PinOffIcon : PinIcon} size={16} />
          </Button>}
          {agent.canManage && agent.profile !== EGGHEAD.profile && <DeleteAgent agent={agent} />}
        </span>
      </div>
      <Group title="Basics">
        <ModelRows agent={agent} className={GROW} lead={<Tile hue="text-hue-violet" icon={AiMagicIcon} />} />
        <AccessPicker owner={agent.owner ?? agent.ownerId} value={{ shared: agent.shared, people: agent.people }} title="Who can use it" className={cn(GROW, 'data-disabled:hover:bg-transparent')} disabled={!agent.canManage} lead={<Tile hue="text-hue-amber" icon={UserMultipleIcon} />}
          onChange={(access) => updateAgent.mutate(access, { onError: toastError })} />
        <ComputerRow agent={agent} />
        <Button type="button" variant="bare" disabled={!agent.canEdit} className={cn(GROW, 'hover:bg-hover')} onClick={() => open('does:soul')}>
          <Tile hue="text-hue-red" icon={SparklesIcon} /><Two title="Soul" note="Who it is and how it sounds, in every chat" /><span className={VALUE}>{soulOf(agent.soul).trim() === DEFAULT_SOUL ? 'Default' : 'Custom'}<I icon={ArrowRight01Icon} size={12} className="shrink-0 text-mute" /></span>
        </Button>
      </Group>
      <Group title="Capabilities" note={`Running code is always on. Turn on what else ${agent.name} may use.`}>
        <label className={GROW}><Tile hue="text-hue-sky" icon={Globe02Icon} /><Two title="Browser" note="A real Chrome it drives, and you can take over" />
          <Switch className="ml-auto" checked={agent.browser} aria-label="Browser" disabled={!agent.canEdit} onCheckedChange={() => change({ browser: !agent.browser })} /></label>
        <CoderRows agent={agent} onChange={(coders) => change({ coders })} />
      </Group>
      <Group title="Threads">
        <ArchiveRow agent={agent} disabled={!agent.canEdit} onPick={(autoArchiveDays) => change({ autoArchiveDays })} />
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
  const memory = (agent.browser ? AGENT_BOX.computerMemoryMib : AGENT_BOX.memoryMib) / 1024
  const chips = [`${AGENT_BOX.cpus} vCPU`, `${memory} GB`, ...agent.browser ? ['Chrome'] : []]
  const [tone, word]: [Tone, string] = agent.asleep ? ['off', 'Asleep'] : agent.health === 'starting' ? ['wait', 'Starting'] : agent.health === 'answering' ? ['on', 'Awake'] : ['bad', 'Not answering']
  return <div className={cn(GROW, 'py-2')}><Tile hue="text-hue-teal" icon={cloud ? CloudIcon : DEVICE_ICONS.server} />
    <span className="grid min-w-0 flex-1 gap-1"><span className="text-sm text-ink">{cloud ? 'Cloud' : 'This server'}</span>
      <span className="flex flex-wrap gap-1.5">{chips.map((chip) => <span key={chip} className="rounded-md bg-hover px-1.5 py-px text-xs text-body">{chip}</span>)}</span></span>
    <span className="flex items-center gap-1.5 text-sm text-body"><Dot tone={tone} />{word}</span>
  </div>
}

const CODER_ROWS = [
  { id: 'claude', name: 'Claude Code', line: 'Steers Claude Code on your Claude seat', plan: 'Claude', glyph: 'anthropic', tint: '[&_path]:fill-[#d97757]!' },
  { id: 'codex', name: 'Codex', line: 'Steers Codex on your ChatGPT plan, and makes images', plan: 'ChatGPT', glyph: 'openai', tint: '' },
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

function ArchiveRow({ agent, disabled, onPick }: { agent: Agent; disabled: boolean; onPick: (days: number | null) => void }) {
  return <DropdownMenu>
    <DropdownMenuTrigger className={cn(GROW, 'hover:bg-hover')} disabled={disabled}>
      <Tile hue="text-hue-slate" icon={ArchiveIcon} /><span className="shrink-0">Archive idle threads</span>
      <span className={ROW_VALUE}><span className="truncate">{archiveWord(agent.autoArchiveDays)}</span><I icon={UnfoldMoreIcon} size={12} className="text-mute" /></span>
    </DropdownMenuTrigger>
    <MenuCard label="Archive idle threads" row>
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
    <ConfirmDialog open={confirming} onOpenChange={setConfirming} question={`Delete ${agent.name}?`} detail="Its chats, memory and skills go with it." action="Delete" onConfirm={() => deleteAgent.mutate(undefined, { onError: toastError })} />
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
    <Head bar title="Access" subtitle={`The apps ${agent.name} uses, and what it may do in each`} />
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
          {other.length > 0 && <Rows>{other.map((connection) => row(connection, agent.canEdit && <Button type="button" variant="ghost" className={cn(PILL, TINT)} disabled={createGrant.isPending} onClick={() => createGrant.mutate({ agentId: agent.id, connectionId: connection.id }, { onError: toastError })}>Add</Button>))}</Rows>}
          <p className="m-0 px-2.5 text-[13px] text-mute">Apps are shared by the whole team. Manage them in <a href="/connections" className="text-ink underline-offset-2 hover:underline">Settings › Apps</a>.</p>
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
    <Head bar title="Channels" subtitle={`Where people talk to ${agent.name}`} count={channels.data ? countOf(channels.data.filter((each) => each.status === 'connected').length, 'connected', 'connected') : undefined} />
    <Body>
      <ErrorNote message={channels.error?.message} />
      <div className={PHONE_GROUP}>{ORDER.map((kind) => {
        const channel = channels.data?.find((each) => each.kind === kind)
        return <div key={kind} className={LINE}>
          <span className="phone:[&_svg]:size-7"><Glyph name={kind} size={18} /></span>
          {channel?.status === 'connected'
            ? <Button type="button" variant="bare" aria-label={`${KINDS[kind]} details`} className="flex min-w-0 flex-1 items-center gap-1.5 text-left" onClick={() => open(kind)}><span className="shrink-0">{KINDS[kind]}</span>{channel.account && <span className="truncate text-mute">· {channel.account}{kind === 'discord' ? ` · ${countOf(channel.allowed.length, 'channel', 'channels')}` : ''}</span>}</Button>
            : <span className="min-w-0 flex-1 truncate">{KINDS[kind]}</span>}
          {channel?.offline && <span title={channel.offline}><Status tone="bad">Offline</Status></span>}
          {channel?.outOfSync && <span title={channel.outOfSync}><Status tone="bad">Name out of sync</Status></span>}
          {channel?.status === 'connected' && <Switch checked aria-label={`Disconnect ${KINDS[kind]}`} disabled={!agent.canEdit} onCheckedChange={() => setLeaving(kind)} />}
          {channel?.status !== 'connected' && <Button type="button" variant="ghost" className={cn(PILL, TINT)} disabled={!agent.canEdit} onClick={() => open(kind)}>{channel ? 'Finish' : 'Connect'}</Button>}
        </div>
      })}</div>
    </Body>
    <ConfirmDialog open={!!gone} onOpenChange={(on) => !on && setLeaving(undefined)} question={`Disconnect ${leaving ? KINDS[leaving] : ''}?`} detail={`${agent.name} stops answering there. Connecting again takes new tokens.`} action="Disconnect"
      onConfirm={() => gone && deleteChannel.mutate(gone, { onError: toastError })} />
  </>
}

function MemoryPane({ agent }: { agent: Agent }) {
  return <div className="flex min-h-0 flex-1 flex-col"><MemoryEditor agent={agent} head={(crumb) => <Head title="Memory" subtitle={`What ${agent.name} remembers`} crumb={crumb} />} /></div>
}

function SkillsPane({ agent }: { agent: Agent }) {
  return <div className="flex min-h-0 flex-1 flex-col"><SkillsBrowser agent={agent} head={(crumb) => <Head title="Skills" subtitle={`What ${agent.name} knows how to do`} crumb={crumb} />} /></div>
}

function RoutinesPane({ agent }: { agent: Agent }) {
  const routines = useRoutines(agent.id)
  const now = new Date()
  return <>
    <Head bar title="Routines" subtitle={`What ${agent.name} does on a schedule`} count={routines.data ? countOf(routines.data.length, 'routine', 'routines') : undefined} />
    <Body>
      <ErrorNote message={routines.error?.message} />
      {!routines.data && !routines.error && <SceneLoading />}
      {routines.data && !routines.data.length && <EmptyState art="routines" title="No routines yet" line={`Ask ${agent.name} to do something on a schedule, like every Monday morning.`} />}
      {routines.data?.map((routine) => <Go key={routine.id} icon={HistoryIcon} label={routine.name} to={`routines:${routine.id}`} chevron="none"
        value={<span className="truncate text-[13px] text-mute">{routine.stopped ? 'Stopped' : routine.nextRunAt ? nextOf({ at: new Date(routine.nextRunAt), now }) : ''}</span>} />)}
    </Body>
  </>
}

function WebhooksPane({ agent }: { agent: Agent }) {
  const webhooks = useWebhooks(agent.id, agent.canEdit)
  const add = agent.canEdit && <Add label="Add webhook" onClick={() => open('webhooks')} />
  return <>
    <Head bar title="Webhooks" subtitle={`Apps that start a thread with ${agent.name}`} count={webhooks.data ? countOf(webhooks.data.length, 'webhook', 'webhooks') : undefined} action={add} />
    <Body>
      <ErrorNote message={webhooks.error?.message} />
      {!webhooks.data && !webhooks.error && <SceneLoading />}
      {webhooks.data && !webhooks.data.length && <EmptyState art="webhooks" title="No webhooks yet" line={`Another app can start a thread with ${agent.name}, like Stripe when a payment fails.`} />}
      {webhooks.data?.map((webhook) => <Go key={webhook.id} icon={WebhookIcon} label={webhook.name} to="webhooks" chevron="none"
        value={<span className="text-[13px] text-mute">{webhook.lastAt ? `Called ${ago(webhook.lastAt)} ago` : 'Not called yet'}</span>} />)}
    </Body>
  </>
}

function countOf(n: number, one: string, many: string) {
  if (!n) return undefined
  return n === 1 ? `1 ${one}` : `${n} ${many}`
}

