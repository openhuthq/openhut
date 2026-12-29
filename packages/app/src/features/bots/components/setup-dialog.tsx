import { grantList } from '@/lib/grant-list'
import { PageAction, PageHeader, DesktopNav } from '@/components/ui/page-header'
import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { SparklesIcon, Pulse01Icon, Message01Icon, Analytics01Icon, BookOpen01Icon, Globe02Icon, CloudIcon, StarIcon, UserMultipleIcon, PinIcon, PinOffIcon, Delete02Icon, HistoryIcon, Key01Icon, Notification01Icon, NotificationOff01Icon, PlugSocketIcon, Settings02Icon, WebhookIcon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { CODERS, CODER_LOOK, type Coder } from '@openhut/common/bots/coder.ts'
import { providerInfo } from '@openhut/common/models/provider.ts'
import { SettingsPicker } from '@/components/settings-picker'
import type { BotPush } from '@openhut/common/team/push.ts'
import { usePushSettings, useUpdatePushSettings } from '@/db/push'
import { useProviders } from '@/db/models'
import { BOT_BOX } from '@openhut/common/bots/box.ts'
import { DEVICE_ICONS } from '@/lib/computers'
import { useCloudUrl, usePushReady } from '@/db/setup'
import type { Channel, ChannelKind } from '@openhut/common/channels/channel.ts'
import { Button, Press } from '@/components/ui/button'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { ConfirmDialog } from '@/components/confirm-button'
import { LoadError } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { RoutineRows, WebhookRows } from '@/components/bot-rows'
import { ListNote, ListRow, Row, Rows, Section, SettingsSkeleton } from '@/components/rows'
import { Dot, type Tone, Status } from '@/components/status'
import { I } from '@/components/ui/icon'
import { WindowClose, InWindow } from '@/components/window'
import { DropdownMenu, DropdownMenuLabel, DropdownMenuTrigger, Choice, MenuCard } from '@/components/ui/dropdown-menu'
import { botPath } from '@/config/paths'
import { AccessPicker } from '@/features/bots/components/access'
import { Face } from '@/components/bot-face'
import { afterPageChange, PhoneHeader, PushBack, PushList, PushPage, SheetClose } from '@/components/push-list'
import { AskBot } from '@/components/ask-bot'
import { EmptyState } from '@/components/empty-state'
import { KeysList } from '@/features/bots/components/secrets'
import { BotUsagePanel } from './usage'
import { ActivityList } from '@/features/bots/components/activity-dialog'
import { SkillsBrowser, type Crumb, type SkillSelection } from '@/features/bots/components/skills-dialog'
import { useDeleteBot, useUpdateBot } from '@/db/bots'
import { useChannels, useDeleteChannel } from '@/features/bots/api/channels'
import { useCreateGrant, useGrants, useConnections } from '@/db/connections'
import { ORDER } from '@/features/bots/channels/channel-kinds'
import { useIsAdmin } from '@/db/people'
import { sizeOf, useComputers, useHomeComputer } from '@/db/computers'
import { ModelRow } from '@/features/bots/components/model-row'
import { PaneBody } from '@/features/bots/components/pane-body'
import { byName, connectionBrand, integration, kindNote } from '@/config/catalog'
import { useRoutines } from '@/db/routines'
import { useWebhooks } from '@/db/webhooks'
import { Feedback } from '@/components/feedback'
import { ModelSetup, useModelSetup } from '@/lib/model-setup'
import { stepOf } from '@/lib/models'
import { navigate, open, underneath, useOpen } from '@/lib/router'
import { cn } from '@/lib/utils'
import { PHONE, useMedia } from '@/lib/media'
import { useLast } from '@/lib/motion'

const SETUP_TABS = [
  { slug: 'general', name: 'General', icon: Settings02Icon, hue: 'text-hue-slate' },
  { slug: 'connections', name: 'Connections', icon: PlugSocketIcon, hue: 'text-hue-red' },
  { slug: 'channels', name: 'Channels', icon: Message01Icon, hue: 'text-hue-blue' },
  { slug: 'skills', name: 'Skills', icon: BookOpen01Icon, hue: 'text-hue-amber' },
  { slug: 'routines', name: 'Routines', icon: HistoryIcon, hue: 'text-hue-green' },
  { slug: 'webhooks', name: 'Webhooks', icon: WebhookIcon, hue: 'text-hue-sky' },
  { slug: 'keys', name: 'Vault', icon: Key01Icon, hue: 'text-hue-amber' },
  { slug: 'usage', name: 'Usage', icon: Analytics01Icon, hue: 'text-hue-sky' },
  { slug: 'activity', name: 'Activity', icon: Pulse01Icon, hue: 'text-hue-blue' },
] as const
const EDITORS_ONLY = ['routines', 'webhooks']

const KINDS: Record<ChannelKind, string> = { slack: 'Slack', discord: 'Discord', telegram: 'Telegram' }

export function SetupDialog({ bot, tab, onClose, children, skill }: { skill?: SkillSelection; bot: Bot; tab: string | undefined; onClose: () => void; children?: ReactNode }) {
  if (tab === 'runtime' || tab === 'tasks') tab = 'general'
  const current = SETUP_TABS.find((each) => each.slug === tab) ?? SETUP_TABS[0]
  const tabs = SETUP_TABS.filter(({ slug }) => bot.canEdit || slug === tab || !EDITORS_ONLY.includes(slug))
  const phone = useMedia(PHONE)
  const step = stepOf(useOpen())
  const setup = useModelSetup(step)
  const inlineProvider = !!step && step !== 'claude'
  const go = (detail?: string) => underneath(() => navigate(botPath({ botId: bot.id, dialog: 'setup', ...detail && { detail } }), true))
  if (phone) return <ModelSetup value={setup}><Dialog size="full" label={`Setup · ${bot.name}`} onClose={onClose} onEscape={inlineProvider ? () => open() : undefined} className="flex flex-col overflow-hidden"><SheetClose value={onClose}>
    <DialogTitle className="sr-only">{`Setup · ${bot.name}`}</DialogTitle>
    <div inert={inlineProvider} className="relative flex min-h-0 flex-1 flex-col overflow-clip">
      <PushList label="Setup" head={<><Face bot={bot} size={28} /><span className="truncate text-base font-semibold">{bot.name}</span></>} items={tabs} onPick={go} />
      {tab && SETUP_TABS.some((each) => each.slug === tab) && <PushPage customHeader key={current.slug} back="Setup" label={current.name} onBack={() => go()}><div className="flex min-h-0 flex-1 flex-col px-4"><InWindow value="Setup"><Pane bot={bot} tab={current.slug} skill={skill} /></InWindow></div></PushPage>}
    </div>
    <InWindow value={current?.name ?? 'Setup'}><div className="absolute left-[env(safe-area-inset-left)] right-[env(safe-area-inset-right)] top-[env(safe-area-inset-top)] bottom-[calc(var(--kb)+var(--safe-bottom))] z-20 flex flex-col overflow-hidden bg-canvas empty:hidden">{children}</div></InWindow></SheetClose>
  </Dialog></ModelSetup>
  return <ModelSetup value={setup}><Dialog size="window" label={`Setup · ${bot.name}`} onClose={onClose} className="flex overflow-hidden phone:flex-col">
    <nav role="tablist" aria-orientation="vertical" aria-label="Setup" className={cn('no-scrollbar flex w-[220px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-hair bg-sidebar px-3 py-6', 'phone:mx-4 phone:mt-1 phone:w-auto phone:shrink-0 phone:flex-row phone:gap-5 phone:overflow-x-auto phone:border-b phone:border-hair phone:bg-transparent phone:p-0 phone:pr-8 phone:[mask-image:linear-gradient(to_right,black_calc(100%-32px),transparent)] phone:[&>[role=tab],&>a]:shrink-0 phone:[&>[role=tab],&>a]:rounded-none phone:[&>[role=tab],&>a]:!bg-transparent phone:[&>[role=tab],&>a]:px-0 phone:[&>[role=tab],&>a]:py-3 phone:[&>[role=tab],&>a]:whitespace-nowrap phone:[&>[role=tab],&>a]:text-base phone:[&>[role=tab],&>a]:text-mute phone:[&>[aria-current=page],&>[aria-selected=true]]:text-ink phone:[&>[aria-current=page],&>[aria-selected=true]]:shadow-[inset_0_-2px_0_var(--ink)] phone:[&_svg]:hidden')}>
      <DialogTitle className="sr-only">{`Setup · ${bot.name}`}</DialogTitle>
      {tabs.map(({ slug, name, icon, hue }) => <ListRow picked={slug === current.slug} key={slug} role="tab" aria-selected={slug === current.slug}
        onClick={() => go(slug)}
        className="focus-visible:underline">
        <I icon={icon} size={20} className={hue} />{name}
      </ListRow>)}
    </nav>
    <section role="tabpanel" aria-label={current.name} className="relative flex min-h-0 min-w-0 flex-1 flex-col pt-[26px] pb-6 pl-[34px] phone:pt-4 phone:pl-4">
      <WindowClose onClose={onClose} />
      <InWindow value="Setup"><Pane bot={bot} tab={current.slug} skill={skill} /></InWindow>
    </section>
    {children}
  </Dialog></ModelSetup>
}

function Pane({ bot, tab, skill }: { skill?: SkillSelection; bot: Bot; tab: typeof SETUP_TABS[number]['slug'] }) {
  switch (tab) {
    case 'connections': return <ConnectionsPane bot={bot} />
    case 'channels': return <ChannelsPane bot={bot} />
    case 'skills': return <SkillsPane bot={bot} skill={skill} />
    case 'routines': return <RoutinesPane bot={bot} />
    case 'webhooks': return <WebhooksPane bot={bot} />
    case 'keys': return <><Head title="Vault" subtitle={`Keys and secrets ${bot.name} uses`} /><PaneBody><KeysList bot={bot} /></PaneBody></>
    case 'usage': return <><Head title="Usage" subtitle={`All-time usage for ${bot.name}`} /><PaneBody><BotUsagePanel bot={bot} /></PaneBody></>
    case 'activity': return <><Head title="Activity" subtitle={`What ${bot.name} did with your connections`} /><PaneBody><ActivityList bot={bot} /></PaneBody></>
    default: return <GeneralPane bot={bot} />
  }
}

function Head({ title, subtitle, count, action, crumb }: { title: string; subtitle: string; count?: string; action?: ReactNode; crumb?: Crumb }) {
  const leave = useContext(PushBack)
  const line = count ? `${subtitle} · ${count}` : subtitle
  if (leave) return <>
    <div data-subpage={crumb ? '' : undefined} className="-mx-4 shrink-0">
      <PhoneHeader back label={title} title={crumb?.label ?? title} action={crumb?.action ?? action} onClose={crumb?.onBack ?? leave} />
    </div>
    {!crumb && <p className="mt-0 mb-3 shrink-0 px-4 text-caption text-mute wrap-anywhere">{line}</p>}
  </>
  if (crumb) return <PageHeader title={crumb.label} className="min-h-8 pr-14 pl-0" leading={<DesktopNav back label={`Back to ${title}`} onClick={crumb.onBack} />} />
  return <div className="mb-5 flex shrink-0 items-end gap-4 pr-8">
    <div className="min-w-0 flex-1">
      <h2 className="m-0 text-2xl font-semibold">{title}</h2>
      <p className="m-0 mt-1 text-sm wrap-anywhere text-body">{line}</p>
    </div>
    {action}
  </div>
}

function GeneralPane({ bot }: { bot: Bot }) {
  const pin = useUpdateBot(bot.id)
  const access = useUpdateBot(bot.id)
  const browser = useUpdateBot(bot.id)
  const coders = useUpdateBot(bot.id)
  return <>
    <Head title="General" subtitle={`Who ${bot.name} is and what it may use`} />
    <PaneBody>
      <div className="flex items-center gap-3.5 pr-0.5 pl-2.5 phone:px-0">
        <Press aria-label="Edit name and face" disabled={!bot.canEdit} onClick={() => open('customize')} className="shrink-0 rounded-full"><Face bot={bot} size={52} /></Press>
        <span className="flex min-w-0 flex-1 flex-col items-start">
          <Press disabled={!bot.canEdit} onClick={() => open('customize')} className="max-w-full truncate text-base font-medium text-ink phone:h-11 phone:w-full">{bot.name}</Press>
          {(bot.canEdit || bot.about) && <Press onClick={() => open('does')} className="max-w-full truncate text-sm text-mute hover:text-ink phone:h-11 phone:w-full">{bot.about || 'Add what it does'}</Press>}
        </span>
        <span className="flex shrink-0 items-center gap-0.5 phone:flex-col">
          {bot.canEdit && <Button size="icon" variant="ghost" aria-pressed={bot.featured} aria-label={bot.featured ? 'Unpin from the top of the sidebar' : 'Pin to the top of the sidebar'} title={bot.featured ? 'Pinned to the top of the sidebar' : 'Pin to the top of the sidebar'} onClick={() => pin.mutate({ featured: !bot.featured })}>
            <I icon={bot.featured ? PinOffIcon : PinIcon} size={16} />
          </Button>}
          {bot.canManage && <DeleteBot bot={bot} />}
        </span>
      </div>
      <Feedback error={pin.error} message="Couldn’t change the pin. Try again." />
      <Group title="Basics">
        <ModelRow bot={bot} />
        <Row icon={<I icon={UserMultipleIcon} size={20} className="text-hue-amber" />} title="Who can use it" wide>
          <AccessPicker owner={bot.owner ?? bot.ownerId} value={{ shared: bot.shared, people: bot.people }} disabled={!bot.canManage} onChange={(value) => access.mutate(value)} />
        </Row>
        <Feedback className={FAILED} error={access.error} message="Couldn’t change access. Check who can use this bot and try again." />
        <PushRow bot={bot} />
        <ComputerRow bot={bot} />
        <Row icon={<I icon={SparklesIcon} size={20} className="text-hue-red" />} title="Soul" note="Who it is and how it sounds">
          <Button size="sm" variant="ghost" aria-label={bot.canEdit ? 'Edit soul' : 'View soul'} onClick={() => open('does:soul')}>{bot.canEdit ? 'Edit' : 'View'}</Button>
        </Row>
      </Group>
      <Group title="Capabilities" note={`Turn on what ${bot.name} may use besides running code.`}>
        <Row icon={<I icon={Globe02Icon} size={20} className="text-hue-sky" />} title="Browser" note={bot.computer ? `Doesn’t work on ${bot.computer.name} yet` : 'A real Chrome it drives, and you can take over'}>
          <Switch checked={bot.browser && !bot.computer} aria-label="Browser" disabled={!bot.canEdit || !!bot.computer} onCheckedChange={(on) => browser.mutate({ browser: on })} />
        </Row>
        <Feedback className={FAILED} error={browser.error} message="Couldn’t change browser access. Try again." />
        <CoderRows bot={bot} onChange={(selected) => coders.mutate({ coders: selected })} />
        <Feedback className={FAILED} error={coders.error} message="Couldn’t save coding tools. Choose them again." />
      </Group>
    </PaneBody>
  </>
}

const FAILED = 'px-2.5 py-2 phone:px-4'

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return <Section title={title}>
    {note && <ListNote>{note}</ListNote>}
    <Rows>{children}</Rows>
  </Section>
}

function ComputerRow({ bot }: { bot: Bot }) {
  const cloud = !!useCloudUrl()
  const admin = useIsAdmin()
  const computers = useComputers().data
  const move = useUpdateBot(bot.id)
  const mine = bot.computer && computers?.find(({ id }) => id === bot.computer?.id)
  const memory = BOT_BOX.memoryMib / 1024
  const hosted = [`${BOT_BOX.cpus} vCPU`, `${memory} GB`]
  const chips = bot.computer ? [...mine ? sizeOf(mine) : [], ...cloud ? ['No credits used'] : []] : hosted
  const here = useHomeComputer()
  const [tone, word]: [Tone, string] = bot.asleep ? ['off', 'Asleep'] : bot.health === 'starting' ? ['wait', 'Starting'] : bot.health === 'answering' ? ['on', 'Awake'] : ['bad', 'Not answering']
  const pick = (computerId: string | null) => { if (computerId !== (bot.computer?.id ?? null)) move.mutate({ computerId }) }
  return <>
    <Row icon={<I icon={cloud && !bot.computer ? CloudIcon : DEVICE_ICONS.server} size={20} className="text-hue-teal" />} title={bot.computer?.name ?? here} note={chips.join(' · ')}>
      {!bot.computer && <Status tone={tone}>{word}</Status>}
      {admin && <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="sm" disabled={move.isPending} />}>{move.isPending ? 'Moving…' : 'Change'}</DropdownMenuTrigger>
        <MenuCard label="Computer" row>
          <DropdownMenuLabel>Files stay behind if you move it</DropdownMenuLabel>
          {computers?.map((each) => <Choice key={each.id} name={each.name} detail={sizeOf(each).join(' · ')} selected={each.id === bot.computer?.id} onClick={() => pick(each.id)} />)}
          <Choice name={here} detail={cloud ? 'Uses credits' : undefined} selected={!bot.computer} onClick={() => pick(null)} />
          <Choice name="Connect a computer…" onClick={() => navigate('/settings/computers?open=connect')} />
        </MenuCard>
      </DropdownMenu>}
    </Row>
    <Feedback className={FAILED} error={move.error} message={move.error?.message} />
  </>
}

const CODER_NOTES: Record<Coder, string> = {
  claude: 'Writes code with your Claude plan',
  codex: 'Writes code and makes images with your ChatGPT plan',
  gemini: 'Writes code with your Google AI plan',
}

function CoderRows({ bot, onChange }: { bot: Bot; onChange: (coders: Coder[]) => void }) {
  const providers = useProviders().data
  const on = bot.coders
  const toggle = (id: Coder) => onChange(on.includes(id) ? on.filter((each) => each !== id) : [...on, id])
  return <>
    {CODERS.map((id) => {
      const missing = providers?.find((each) => each.id === id && !each.connected)
      return <Row key={id} icon={<Glyph name={CODER_LOOK[id].glyph} size={20} />} title={CODER_LOOK[id].name} note={missing ? `Connect ${providerInfo(missing.id).short} in Settings › AI Providers to use it` : CODER_NOTES[id]}>
        <Switch checked={on.includes(id)} aria-label={CODER_LOOK[id].name} disabled={!bot.canManage} onCheckedChange={() => toggle(id)} />
      </Row>
    })}
    {on.length > 1 && <Row icon={<I icon={StarIcon} size={20} className="text-hue-slate" />} title="Preferred for code" wide>
      <SettingsPicker label="Preferred for code" value={CODER_LOOK[on[0]].name} icon={<Glyph name={CODER_LOOK[on[0]].glyph} size={16} />} disabled={!bot.canManage}
        options={CODERS.map((id) => ({ id, name: CODER_LOOK[id].name, icon: <Glyph name={CODER_LOOK[id].glyph} size={16} />, selected: on[0] === id, pick: () => onChange([id, ...on.filter((each) => each !== id)]) }))} />
    </Row>}
  </>
}

const PUSH_WORD: Record<BotPush | 'default', string> = { default: 'As in my settings', mine: 'Only replies to me', off: 'Off' }

function PushRow({ bot }: { bot: Bot }) {
  const ready = usePushReady()
  const settings = usePushSettings()
  const update = useUpdatePushSettings()
  if (!ready || settings.isError) return null
  const value = settings.data?.agents[bot.id] ?? 'default'
  return <>
    <Row icon={<I icon={Notification01Icon} size={20} className="text-hue-blue" />} title="Notifications" note="Pushes to your phone, just for you" wide>
      <SettingsPicker label="Notifications" value={settings.data ? PUSH_WORD[value] : ''} disabled={!settings.data || update.isPending}
        options={(['default', 'mine', 'off'] as const).map((mode) => ({ id: mode, name: PUSH_WORD[mode], icon: <I icon={mode === 'off' ? NotificationOff01Icon : Notification01Icon} className="text-mute" />, selected: value === mode, pick: () => update.mutate({ agents: { [bot.id]: mode === 'default' ? null : mode } }) }))} />
    </Row>
    <Feedback className={FAILED} error={update.error} message="Couldn’t save notifications. Choose again." />
  </>
}

function DeleteBot({ bot }: { bot: Bot }) {
  const deleteBot = useDeleteBot(bot.id)
  const [confirming, setConfirming] = useState(false)
  return <>
    <Button size="icon" variant="destructive-ghost" aria-label={`Delete ${bot.name}`} title="Delete" onClick={() => setConfirming(true)}><I icon={Delete02Icon} size={16} /></Button>
    <ConfirmDialog open={confirming} onOpenChange={setConfirming} question={`Delete ${bot.name}?`} detail="Its chats, skills, routines and webhooks go with it." action="Delete" onConfirm={() => deleteBot.mutate()} />
  </>
}

function ConnectionsPane({ bot }: { bot: Bot }) {
  const connections = useConnections()
  const grants = useGrants({ agentId: bot.id })
  const createGrant = useCreateGrant()
  const all = byName(connections.data ?? [], (each) => each.name)
  const access = grantList({ ...connections, data: connections.data && all }, grants, bot.canEdit)
  const { used, other, writable } = access.state === 'ready' ? access : { used: [], other: [], writable: false }
  const saving = (id: string) => !grants.data?.find((grant) => grant.connectionId === id)?.createdAt
  const row = (connection: (typeof all)[number], action: ReactNode) => <Row key={connection.id} icon={<Glyph name={connectionBrand(connection)} size={20} />} title={connection.name} note={kindNote(connection) || integration(connection.kind)?.short}>{action}</Row>
  return <>
    <Head title="Connections" subtitle={`What ${bot.name} can use, and what it may do in each`} action={bot.canEdit && <PageAction onClick={() => open('add-connection')}>Add connection</PageAction>} />
    <PaneBody>
      {access.state === 'error' && <LoadError of={[connections, grants]} />}
      {access.state === 'loading' && <Section title={`${bot.name} uses`}><SettingsSkeleton count={4} /></Section>}
      {access.state === 'ready' && !all.length && <EmptyState art="connections" title="No connections yet" line={bot.canEdit ? `Add Gmail, GitHub or a database, and ${bot.name} can use it.` : `${bot.name}’s owner or an admin can add Gmail, GitHub or a database.`} />}
      {access.state === 'ready' && all.length > 0 && <Section title={`${bot.name} uses`} action={<span className="text-mute">{used.length}</span>}>
        {used.length ? <Rows>{used.map((connection) => row(connection, <Button size="sm" variant="ghost" disabled={!writable || saving(connection.id)} onClick={() => open(`connections:${connection.id}`)}>Manage</Button>))}</Rows>
          : <ListNote>{writable && other.length ? 'Nothing yet. Add one below.' : 'Nothing yet.'}</ListNote>}
      </Section>}
      {other.length > 0 && <Section title="Other team connections">
        <Feedback className={FAILED} error={createGrant.error} message={`Couldn’t add ${all.find((each) => each.id === createGrant.variables?.connectionId)?.name ?? 'the connection'}. Check access and try again.`} />
        <Rows>{other.map((connection) => row(connection, bot.canEdit && <Button size="sm" variant="ghost" disabled={!writable} onClick={() => createGrant.mutate({ botId: bot.id, connectionId: connection.id })}>Add</Button>))}</Rows>
        <ListNote>Connections are shared by the whole team. Manage them in <a href="/connections" className="text-ink underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center phone:text-action">Settings › Connections</a>.</ListNote>
      </Section>}
    </PaneBody>
  </>
}

const CHANNEL_BONES = ORDER.map((kind) => ({ icon: <Glyph name={kind} size={20} />, title: KINDS[kind], note: 'Not connected', action: 'button' as const }))

function ChannelsPane({ bot }: { bot: Bot }) {
  const channels = useChannels(bot.id)
  const deleteChannel = useDeleteChannel()
  const [leaving, setLeaving] = useState<ChannelKind>()
  const gone = channels.data?.find((each) => each.kind === leaving)
  const asked = useLast(gone)
  const live = asked?.status === 'connected'
  const kindName = asked ? KINDS[asked.kind] : ''
  return <>
    <Head title="Channels" subtitle={`Where people talk to ${bot.name}`} />
    <PaneBody>
      <LoadError of={channels} />
      {!channels.data && !channels.error && <SettingsSkeleton rows={CHANNEL_BONES} />}
      {channels.data && <Rows>{ORDER.map((kind) => {
        const channel = channels.data?.find((each) => each.kind === kind)
        const connected = channel?.status === 'connected'
        return <Row key={kind} icon={<Glyph name={kind} size={20} />} title={KINDS[kind]} note={channel ? <ChannelNote channel={channel} /> : 'Not connected'}>
          {bot.canEdit && <Button size="sm" variant="ghost" aria-label={connected ? `Manage ${KINDS[kind]}` : undefined} onClick={() => open(kind)}>{channel ? connected ? 'Manage' : 'Finish' : 'Connect'}</Button>}
          {connected && bot.canEdit && <Switch checked aria-label={`Disconnect ${KINDS[kind]}`} onCheckedChange={() => setLeaving(kind)} />}
          {channel && !connected && bot.canEdit && <Button size="icon-sm" variant="destructive-ghost" aria-label={`Remove ${KINDS[kind]} setup`} title="Remove setup" onClick={() => setLeaving(kind)}><I icon={Delete02Icon} size={16} /></Button>}
        </Row>
      })}</Rows>}
    </PaneBody>
    <ConfirmDialog open={!!gone} onOpenChange={(on) => !on && setLeaving(undefined)} question={live ? `Disconnect ${kindName}?` : `Remove ${kindName} setup?`}
      detail={live ? `${bot.name} stops answering there. Connecting again takes new tokens.` : 'You can start again with a new token.'} action={live ? 'Disconnect' : 'Remove'}
      onConfirm={() => { if (gone) deleteChannel.mutate(gone) }} />
  </>
}

function ChannelNote({ channel }: { channel: Channel }) {
  if (channel.status !== 'connected') return 'Setup isn’t finished'
  const trouble = channel.offline ?? channel.outOfSync
  const where = [channel.account, channel.kind === 'discord' && countOf(channel.allowed.length, 'channel', 'channels')].filter(Boolean).join(' · ') || 'Connected'
  if (!trouble) return where
  return <span title={trouble}><Dot tone="bad" className="mr-1.5 inline-block align-middle" />{channel.offline ? 'Offline' : 'Name out of sync'} · {where}</span>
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
      const row = document.querySelector<HTMLElement>(`[data-push] [data-item="${CSS.escape(saved)}"] button`)
      row?.focus({ preventScroll: true })
      row?.scrollIntoView({ block: 'nearest' })
    })
  }, [phone, opened, section])
}

function RoutinesPane({ bot }: { bot: Bot }) {
  useSetupReturn('routines')
  const routines = useRoutines(bot.id, bot.canEdit)
  return <>
    <Head title="Routines" subtitle={`What ${bot.name} does on a schedule`} count={routines.data && countOf(routines.data.length, 'routine', 'routines')} />
    <PaneBody>
      <LoadError of={routines} />
      {!routines.data && !routines.error && <SettingsSkeleton plain count={4} />}
      {routines.data?.length === 0 && <EmptyState art="routines" title="No routines yet" line={`Ask ${bot.name} to do something on a schedule, like every Monday morning.`} action={<AskBot bot={bot} text="Every Monday at 9am, " />} />}
      <RoutineRows routines={routines.data ?? []} onOpen={(id) => open(`routines:${id}`)} />
    </PaneBody>
  </>
}

function WebhooksPane({ bot }: { bot: Bot }) {
  useSetupReturn('webhooks')
  const phone = useMedia(PHONE)
  const webhooks = useWebhooks(bot.id, bot.canEdit)
  return <>
    <Head title="Webhooks" subtitle={`Services that send work to ${bot.name}`} count={webhooks.data && countOf(webhooks.data.length, 'webhook', 'webhooks')}
      action={bot.canEdit && <span data-item="webhooks"><PageAction onClick={() => open('webhooks')}>{phone ? 'Add' : 'Add webhook'}</PageAction></span>} />
    <PaneBody>
      <LoadError of={webhooks} />
      {!webhooks.data && !webhooks.error && <SettingsSkeleton plain count={4} />}
      {webhooks.data?.length === 0 && <EmptyState art="webhooks" title="No webhooks yet" line={`Another service can send work to ${bot.name}, like Stripe when a payment fails.`} />}
      <WebhookRows webhooks={webhooks.data ?? []} onOpen={(id) => open(`webhooks:${id}`)} />
    </PaneBody>
  </>
}

function countOf(n: number, one: string, many: string) {
  if (!n) return undefined
  return n === 1 ? `1 ${one}` : `${n} ${many}`
}

