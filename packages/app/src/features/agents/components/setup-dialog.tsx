import { useState, type ReactNode } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import { ArrowLeft01Icon, AiBrain01Icon, CheckListIcon, TaskAdd01Icon, TaskEdit01Icon, ViewIcon, Analytics01Icon, ArchiveIcon, ArchiveOffIcon, UnfoldMoreIcon, ArrowRight01Icon, BookOpen01Icon, Cancel01Icon, Delete02Icon, Globe02Icon, HistoryIcon, Key01Icon, Link01Icon, Notification01Icon, PencilEdit02Icon, PlayIcon, PlusSignIcon, Settings02Icon, SourceCodeIcon, StarIcon, StopIcon, WebhookIcon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { ChannelKind } from '@openhut/common/channels/channel.ts'
import { Button } from '@/components/ui/button'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { ConfirmDialog, useConfirming } from '@/components/confirm-button'
import { ErrorNote } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { Choice, I, InWindow, MenuCard, PHONE_TABS, PILL, ROW, ROW_VALUE, Row, Rows, Status, TINT } from '@/components/kit'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { agentPath } from '@/config/paths'
import { AccessPicker } from '@/features/agents/components/access'
import { Face } from '@/components/agent-face'
import { PushList, PushPage, SheetClose } from '@/components/push-list'
import { MemoryEditor } from '@/features/agents/components/memory-dialog'
import { EmptyScene, SceneLoading } from '@/components/empty-art'
import { KeysList } from '@/features/agents/components/secrets'
import { ActivityList } from '@/features/agents/components/activity-dialog'
import { SkillsBrowser, type Crumb } from '@/features/agents/components/skills-dialog'
import { useDeleteAgent } from '@/features/agents/api/agents'
import { useChannels, useDeleteChannel } from '@/features/agents/api/channels'
import { useCreateGrant, useDeleteGrant, useGrants } from '@/lib/queries/grants'
import { useUpdateAgent } from '@/lib/queries/agents'
import { ORDER } from '@/features/agents/channels/channel-kinds'
import { HarnessRow, ModelRows } from '@/features/agents/components/model-rows'
import { RunsOnRow } from '@/features/agents/components/move'
import { useFeatures } from '@/lib/queries/computers'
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
  { slug: 'connections', name: 'Connections', icon: Link01Icon, hue: 'text-hue-red' },
  { slug: 'channels', name: 'Channels', icon: Notification01Icon, hue: 'text-hue-blue' },
  { slug: 'memory', name: 'Memory', icon: AiBrain01Icon, hue: 'text-hue-violet' },
  { slug: 'skills', name: 'Skills', icon: BookOpen01Icon, hue: 'text-hue-amber' },
  { slug: 'routines', name: 'Routines', icon: HistoryIcon, hue: 'text-hue-green' },
  { slug: 'webhooks', name: 'Webhooks', icon: WebhookIcon, hue: 'text-hue-sky' },
  { slug: 'keys', name: 'Vault', icon: Key01Icon, hue: 'text-hue-amber' },
  { slug: 'activity', name: 'Activity', icon: Analytics01Icon, hue: 'text-hue-blue' },
] as const

const LINE = 'flex h-[42px] w-full items-center gap-3 text-[13.5px] text-ink no-underline'
const PHONE_GROUP = 'flex flex-col phone:overflow-hidden phone:rounded-2xl phone:bg-card dark:phone:bg-raised/75 phone:[&>*+*]:relative phone:[&>*+*]:before:absolute phone:[&>*+*]:before:top-0 phone:[&>*+*]:before:right-0 phone:[&>*+*]:before:left-[58px] phone:[&>*+*]:before:h-px phone:[&>*+*]:before:bg-hair phone:[&>*]:h-auto phone:[&>*]:min-h-12 phone:[&>*]:px-3.5 phone:[&>*]:gap-4 phone:[&>*]:text-[16px]'
const VALUE = 'ml-auto inline-flex min-w-0 items-center gap-1.5 text-[13.5px] text-body'
const CARD = 'flex flex-col overflow-hidden rounded-lg border border-hair phone:rounded-2xl phone:border-0 phone:bg-card dark:phone:bg-raised/75 [&>*+*]:shadow-[inset_0_1px_0_var(--hair)] phone:[&>*+*]:shadow-none phone:[&>*+*]:relative phone:[&>*+*]:before:absolute phone:[&>*+*]:before:top-0 phone:[&>*+*]:before:right-0 phone:[&>*+*]:before:left-[40px] phone:[&>*+*]:before:h-px phone:[&>*+*]:before:bg-hair [&>*]:mx-0 [&>*]:flex [&>*]:h-auto [&>*]:min-h-10 [&>*]:w-full [&>*]:items-center [&>*]:gap-3 [&>*]:rounded-none [&>*]:px-3 [&>*]:text-[13.5px]'
const KINDS: Record<ChannelKind, string> = { slack: 'Slack', discord: 'Discord', whatsapp: 'WhatsApp', telegram: 'Telegram' }

export function SetupDialog({ agent, tab, onClose, children }: { agent: Agent; tab: string | undefined; onClose: () => void; children?: ReactNode }) {
  const current = SETUP_TABS.find((each) => each.slug === tab) ?? SETUP_TABS[0]
  const phone = useMedia(PHONE)
  const go = (detail?: string) => navigate(agentPath({ agentId: agent.id, dialog: 'setup', ...detail && { detail } }), true)
  if (phone) return <Dialog size="window" label={`Setup · ${agent.name}`} onClose={onClose} className="flex flex-col overflow-hidden bg-sidebar"><SheetClose value={onClose}>
    <DialogTitle className="sr-only">{`Setup · ${agent.name}`}</DialogTitle>
    {tab === 'tasks' && <PushPage key="tasks" back="General" label="Tasks" onBack={() => go('general')}><div className="flex min-h-0 flex-1 flex-col px-4"><Body><TaskTools /></Body></div></PushPage>}
    {tab !== 'tasks' && (tab && SETUP_TABS.some((each) => each.slug === tab)
      ? <PushPage key={current.slug} back="Setup" label={current.name} onBack={() => go()}><div className="flex min-h-0 flex-1 flex-col px-4"><Pane agent={agent} tab={current.slug} /></div></PushPage>
      : <PushList head={<><Face agent={agent} size={44} /><span className="truncate text-[17px] font-semibold">{agent.name}</span></>} items={SETUP_TABS} onPick={go} />)}
    <InWindow value={current?.name ?? 'Setup'}><div className="absolute inset-x-0 top-3 bottom-0 z-20 flex flex-col overflow-hidden bg-sidebar empty:hidden">{children}</div></InWindow></SheetClose>
  </Dialog>
  return <Dialog size="window" label={`Setup · ${agent.name}`} onClose={onClose} className="flex overflow-hidden phone:flex-col phone:bg-sidebar">
    <nav role="tablist" aria-orientation="vertical" aria-label="Setup" className={cn('no-scrollbar flex w-[198px] shrink-0 flex-col gap-0.5 overflow-y-auto bg-sidebar px-3 py-4', PHONE_TABS)}>
      <DialogTitle className="sr-only">{`Setup · ${agent.name}`}</DialogTitle>
      {SETUP_TABS.map(({ slug, name, icon, hue }) => <Button key={slug} type="button" variant="bare" role="tab" aria-selected={slug === current.slug}
        onClick={() => navigate(agentPath({ agentId: agent.id, dialog: 'setup', detail: slug }), true)}
        className="flex shrink-0 items-center gap-[9px] rounded-lg px-[9px] py-[7px] text-[13px]/[18px] text-ink hover:bg-hover aria-selected:bg-picked">
        <I icon={icon} size={18} className={hue} />{name}
      </Button>)}
    </nav>
    <section role="tabpanel" aria-label={current.name} className="relative flex min-h-0 min-w-0 flex-1 flex-col pt-[26px] pb-6 pl-[34px] phone:pt-4 phone:pl-4">
      <Button type="button" size="icon" aria-label="Close" title="Close (Esc)" className="absolute top-2.5 right-2.5 z-10 rounded-full text-mute phone:hidden" onClick={onClose}><I icon={Cancel01Icon} size={16} /></Button>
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
      ? <h2 className="m-0 flex min-w-0 items-center gap-1.5 pr-[52px] text-[15px]/[22px] font-medium phone:pr-0"><Button type="button" variant="bare" className="h-auto p-0 text-[15px] font-medium text-mute hover:text-ink" onClick={crumb.onBack}>{title}</Button><I icon={ArrowRight01Icon} size={13} className="shrink-0 text-mute-2" /><span className="min-w-0 truncate">{crumb.label}</span></h2>
      : <h2 className="m-0 pr-[52px] text-[15px]/[22px] font-medium phone:sr-only">{title}</h2>}
    {subtitle && <p className="m-0 pr-[52px] text-[12.5px]/[18px] text-mute phone:pr-0">{subtitle}</p>}
    {bar || count || action ? <div className="mt-[18px] mb-1.5 flex min-h-[26px] items-center pr-8 text-[12px]/[16px] text-mute phone:px-3.5 phone:text-[13px]">{count}<span className="ml-auto">{action}</span></div> : <div className="h-[18px]" />}
  </div>
}

function Add({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return <Button type="button" variant="primary" className={cn(PILL, 'gap-1', TINT)} disabled={disabled} onClick={onClick}><I icon={PlusSignIcon} size={14} />{label}</Button>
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
  const features = useFeatures(agent.runsOn ?? undefined)
  const change = (patch: Parameters<typeof updateAgent.mutate>[0]) => updateAgent.mutate(patch, { onError: toastError })
  const browser = features.browser || agent.browser
  const [tools, setTools] = useState(false)
  const phone = useMedia(PHONE)
  if (tools) return <><Head title="General" crumb={{ label: 'Tasks', onBack: () => setTools(false) }} /><Body><TaskTools /></Body></>
  return <>
    <Head title="General" subtitle={`How ${agent.name} works and who can use it`} />
    <Body>
      <div className="mb-5">
        <Button type="button" variant="bare" disabled={!agent.canEdit} onClick={() => open('customize')} className="flex w-full items-center gap-3 rounded-lg border border-hair px-3 py-2.5 text-left hover:bg-hover disabled:hover:bg-transparent phone:rounded-2xl phone:border-0 phone:bg-card dark:phone:bg-raised/75">
          <Face agent={agent} size={44} />
          <span className="min-w-0 flex-1 truncate text-[15px]/[20px] font-medium text-ink">{agent.name}</span>
          {agent.canEdit && <span className={VALUE}>Edit<I icon={ArrowRight01Icon} size={12} className="shrink-0 text-mute" /></span>}
        </Button>
      </div>
      <Card title="Identity">
        <Go icon={PencilEdit02Icon} label="What it does" value={<span className="max-w-[300px] truncate">{agent.summary || 'Not set yet'}</span>} to="does" />
        <label className={LINE}><I icon={StarIcon} size={15} className="text-mute" /><span className="flex min-w-0 gap-2">Featured<span className="truncate text-mute phone:hidden">At the top of the sidebar</span></span>
          <Switch className="ml-auto" checked={agent.featured} aria-label="Featured" disabled={!agent.canEdit || updateAgent.isPending} onCheckedChange={() => change({ featured: !agent.featured })} /></label>
      </Card>
      <Card title="Model and runtime">
        <ModelRows agent={agent} />
        <HarnessRow agent={agent} />
        <RunsOnRow agent={agent} />
      </Card>
      <Card title="Access">
        <AccessPicker owner={agent.owner ?? agent.ownerId} value={{ shared: agent.shared, people: agent.people }} title="Who can use it" className={cn(ROW, 'data-disabled:hover:bg-transparent')} disabled={!agent.canManage}
          onChange={(access) => updateAgent.mutate(access, { onError: toastError })} />
        <ArchiveRow agent={agent} disabled={!agent.canEdit} onPick={(autoArchiveDays) => change({ autoArchiveDays })} />
      </Card>
      <Card title="Abilities">
        {agent.canManage && <label className={LINE}><I icon={SourceCodeIcon} size={15} className="text-mute" />Run code<Switch className="ml-auto" checked={agent.codeExecution} aria-label="Run code" disabled={!agent.canEdit || updateAgent.isPending} onCheckedChange={() => change({ codeExecution: !agent.codeExecution })} /></label>}
        <label className={LINE} title={browser ? undefined : 'The computer it runs on can’t give agents a browser.'}><I icon={Globe02Icon} size={15} className="text-mute" />Browser
          {!browser && <span className="ml-auto text-[12.5px] text-mute">Not available</span>}
          <Switch className={cn(browser && 'ml-auto')} checked={agent.browser} aria-label="Browser" disabled={!browser || !agent.canEdit || updateAgent.isPending} onCheckedChange={() => change({ browser: !agent.browser })} /></label>
        <Button type="button" variant="bare" className={cn(LINE, 'hover:bg-hover')} onClick={() => phone ? navigate(agentPath({ agentId: agent.id, dialog: 'setup', detail: 'tasks' }), true) : setTools(true)}>
          <I icon={CheckListIcon} size={15} className="text-mute" />Tasks<span className={VALUE}>{TASK_TOOLS.length} tools<I icon={ArrowRight01Icon} size={12} className="shrink-0 text-mute" /></span>
        </Button>
      </Card>
      {agent.canEdit && <Card title="Stop or delete">
        <StopStart agent={agent} />
        {agent.canManage && <DeleteAgent agent={agent} />}
      </Card>}
    </Body>
  </>
}

const TASK_TOOLS: { icon: IconSvgElement; name: string; line: string }[] = [
  { icon: TaskAdd01Icon, name: 'Add a task', line: 'Tracks work that outlasts one chat' },
  { icon: CheckListIcon, name: 'Check tasks', line: 'Sees what’s open before starting' },
  { icon: TaskEdit01Icon, name: 'Update a task', line: 'Moves it, adds a note or links a pull request' },
  { icon: ViewIcon, name: 'Read a task', line: 'Reads its details, pull requests and notes' },
]

function TaskTools() {
  return <div className="flex flex-col">
    {TASK_TOOLS.map((tool) => <div key={tool.name} className="flex min-h-[52px] items-center gap-3">
      <I icon={tool.icon} size={15} className="shrink-0 text-mute" />
      <span className="grid min-w-0 flex-1"><span className="truncate text-[13.5px] text-ink">{tool.name}</span><span className="truncate text-[12px] text-mute">{tool.line}</span></span>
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
    <DropdownMenuTrigger className={ROW} disabled={disabled}>
      <I icon={ArchiveIcon} size={15} className="shrink-0 text-mute" /><span className="shrink-0">Archive idle threads</span>
      <span className={ROW_VALUE}><span className="truncate">{archiveWord(agent.autoArchiveDays)}</span><I icon={UnfoldMoreIcon} size={12} className="text-mute" /></span>
    </DropdownMenuTrigger>
    <MenuCard label="Archive idle threads" row>
      {ARCHIVE_AFTER.map((days) => <Choice key={days ?? 'never'} icon={<I icon={days === null ? ArchiveOffIcon : ArchiveIcon} />} name={archiveWord(days)}
        selected={agent.autoArchiveDays === days} onClick={() => onPick(days)} />)}
    </MenuCard>
  </DropdownMenu>
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return <section className="flex flex-col [&+&]:mt-5">
    <h3 className="m-0 mb-1.5 text-[12px]/[16px] font-medium text-mute phone:px-3.5 phone:text-[13px] phone:font-normal">{title}</h3>
    <div className={CARD}>{children}</div>
  </section>
}

function StopStart({ agent }: { agent: Agent }) {
  const updateAgent = useUpdateAgent(agent.id)
  const running = agent.wanted === 'running'
  return <Button type="button" variant="bare" className={cn(LINE, 'rounded-md hover:bg-hover -mx-2.5 w-[calc(100%+20px)] px-2.5')} disabled={updateAgent.isPending}
    onClick={() => updateAgent.mutate({ wanted: running ? 'stopped' : 'running' }, { onError: toastError })}>
    <I icon={running ? StopIcon : PlayIcon} size={15} className={running ? 'text-hue-red' : 'text-hue-green'} />{running ? 'Stop' : 'Start'}
    <span className={VALUE}>{running ? 'Running' : 'Stopped'}</span>
  </Button>
}

function DeleteAgent({ agent }: { agent: Agent }) {
  const deleteAgent = useDeleteAgent(agent.id)
  const { confirming, setConfirming, box } = useConfirming()
  if (!confirming) return <Button type="button" variant="bare" aria-label={`Delete ${agent.name}`} className="inline-flex h-[42px] items-center gap-3 self-start text-[13.5px] text-fail" onClick={() => setConfirming(true)}><I icon={Delete02Icon} size={15} />Delete</Button>
  return <div ref={box} className="mt-1.5 flex min-h-9 items-center gap-2">
    <span className="min-w-0 flex-1 text-[13px]/[18px] text-body">Delete {agent.name}? Its chats, memory and skills go with it.</span>
    <Button type="button" variant="secondary" className={PILL} autoFocus onClick={() => setConfirming(false)}>Cancel</Button>
    <Button type="button" variant="destructive" className={PILL} disabled={deleteAgent.isPending} onClick={() => deleteAgent.mutate(undefined, { onError: toastError })}>Delete</Button>
  </div>
}

function ConnectionsPane({ agent }: { agent: Agent }) {
  const connections = useConnections()
  const grants = useGrants({ agentId: agent.id })
  const createGrant = useCreateGrant()
  const deleteGrant = useDeleteGrant()
  const busy = createGrant.isPending || deleteGrant.isPending
  return <>
    <Head bar title="Connections" subtitle={`Apps ${agent.name} can read and use`} count={connections.data ? (connections.data.length ? countOf(grants.data?.length ?? 0, 'app on', 'apps on') : undefined) : undefined} action={agent.canEdit && !!connections.data?.length && <Add label="Add app" onClick={() => open('add-app')} />} />
    <Body>
      <ErrorNote message={(connections.error ?? grants.error)?.message} />
      {!connections.data && !connections.error && <SceneLoading />}
      {connections.data && !connections.data.length && <EmptyScene kind="connections" title="No apps yet" line={`Add Gmail, GitHub or a database, and ${agent.name} can use it.`} action={agent.canEdit && <Button type="button" variant="primary" className="h-11 rounded-xl px-5 text-[16px]" onClick={() => open('add-app')}>Add an app</Button>} />}
      <Rows>{byName(connections.data ?? [], (each) => each.name).map((connection) => {
        const grant = grants.data?.find((each) => each.connectionId === connection.id)
        const title = grant ? <Button type="button" variant="bare" className="h-auto max-w-full truncate p-0 text-left font-[inherit] text-[inherit]" onClick={() => open(`apps:${connection.id}`)} title="Permissions">{connection.name}</Button> : connection.name
        return <Row key={connection.id} icon={<Glyph name={connectionBrand(connection)} size={22} />} title={title} note={integration(connection.kind)?.short ?? kindNote(connection)}>
          <Switch checked={!!grant} aria-label={`${agent.name} can use ${connection.name}`} disabled={!agent.canEdit || busy}
            onCheckedChange={(on) => on ? createGrant.mutate({ agentId: agent.id, connectionId: connection.id }, { onError: toastError }) : grant && deleteGrant.mutate(grant, { onError: toastError })} />
        </Row>
      })}</Rows>
    </Body>
  </>
}

function ChannelsPane({ agent }: { agent: Agent }) {
  const channels = useChannels(agent.id)
  const features = useFeatures(agent.runsOn ?? undefined)
  const deleteChannel = useDeleteChannel()
  const [leaving, setLeaving] = useState<ChannelKind>()
  const gone = channels.data?.find((each) => each.kind === leaving)
  return <>
    <Head bar title="Channels" subtitle={`Where people talk to ${agent.name}`} count={channels.data ? countOf(channels.data.filter((each) => each.status === 'connected').length, 'connected', 'connected') : undefined} />
    <Body>
      <ErrorNote message={channels.error?.message} />
      <div className={PHONE_GROUP}>{ORDER.map((kind) => {
        const channel = channels.data?.find((each) => each.kind === kind)
        const hermesOnly = agent.harness === 'claude-code' && kind !== 'discord'
        return <div key={kind} className={LINE}>
          <span className="phone:[&_svg]:size-7"><Glyph name={kind} size={18} /></span>
          {channel?.status === 'connected'
            ? <Button type="button" variant="bare" aria-label={`${KINDS[kind]} details`} className="flex min-w-0 flex-1 items-center gap-1.5 text-left" onClick={() => open(kind)}><span className="shrink-0">{KINDS[kind]}</span>{channel.account && <span className="truncate text-mute">· {channel.account}{kind === 'discord' ? ` · ${countOf(channel.allowed.length, 'channel', 'channels')}` : ''}</span>}</Button>
            : <span className="min-w-0 flex-1 truncate">{KINDS[kind]}</span>}
          {channel?.offline && <span title={channel.offline}><Status tone="bad">Offline</Status></span>}
          {channel?.outOfSync && <span title={channel.outOfSync}><Status tone="bad">Name out of sync</Status></span>}
          {channel?.status === 'connected' && <Switch checked aria-label={`Disconnect ${KINDS[kind]}`} disabled={!agent.canEdit} onCheckedChange={() => setLeaving(kind)} />}
          {channel?.status !== 'connected' && hermesOnly && <span className="text-[12.5px] text-mute phone:text-[15px]" title="Claude Code agents can’t use this channel yet.">Needs Hermes</span>}
          {channel?.status !== 'connected' && !hermesOnly && kind === 'whatsapp' && !features.whatsapp && <span className="text-[12.5px] text-mute phone:text-[15px]" title="The computer it runs on can’t run the WhatsApp bridge.">Not available</span>}
          {channel?.status !== 'connected' && !hermesOnly && (kind !== 'whatsapp' || features.whatsapp) && <Button type="button" variant="ghost" className={cn(PILL, TINT)} disabled={!agent.canEdit} onClick={() => open(kind)}>{channel ? 'Finish' : 'Connect'}</Button>}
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
      {routines.data && !routines.data.length && <EmptyScene kind="routines" title="No routines yet" line={`Ask ${agent.name} to do something on a schedule, like every Monday morning.`} />}
      {routines.data?.map((routine) => <Go key={routine.id} icon={HistoryIcon} label={routine.name} to={`routines:${routine.id}`} chevron="none"
        value={<span className="truncate text-[12.5px] text-mute">{routine.stopped ? 'Stopped' : routine.nextRunAt ? nextOf({ at: new Date(routine.nextRunAt), now }) : ''}</span>} />)}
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
      {webhooks.data && !webhooks.data.length && <EmptyScene kind="webhooks" title="No webhooks yet" line={`Another app can start a thread with ${agent.name}, like Stripe when a payment fails.`} />}
      {webhooks.data?.map((webhook) => <Go key={webhook.id} icon={WebhookIcon} label={webhook.name} to="webhooks" chevron="none"
        value={<span className="text-[12.5px] text-mute">{webhook.lastAt ? `Called ${ago(webhook.lastAt)} ago` : 'Not called yet'}</span>} />)}
    </Body>
  </>
}

function countOf(n: number, one: string, many: string) {
  if (!n) return undefined
  return n === 1 ? `1 ${one}` : `${n} ${many}`
}

