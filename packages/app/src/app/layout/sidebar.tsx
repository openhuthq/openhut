import { useEffect, useState, type ReactElement } from 'react'
import { AlertCircleIcon, Delete02Icon, GridViewIcon, InboxIcon, StarIcon, KanbanIcon, Tick02Icon, Logout01Icon, Message01Icon, MessageMultiple01Icon, PencilEdit02Icon, PlayIcon, PlusSignIcon, Settings02Icon, Share08Icon, SidebarLeftIcon, StopIcon } from '@hugeicons/core-free-icons'
import type { OpenHutAgent } from '@/lib/openhut'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, LongPressMenu } from '@/components/ui/dropdown-menu'
import { ConfirmDialog } from '@/components/confirm-button'
import { Glyph } from '@/components/glyph'
import { Hut } from '@/components/hut'
import { SIDEBAR } from '@/components/sidebar-scale'
import { SidebarSection } from '@/components/sidebar-section'
import { GLASS, HOVER, I, ICON_BUTTON, PICKED, SURFACE } from '@/components/kit'
import { PersonFace } from '@/components/custom/person-face'
import { agentPath, INBOX_PATH, NEW_THREAD_PATH } from '@/config/paths'
import type { SourcedThread } from '@/lib/places'
import { useDeleteAgent } from '@/features/agents/api/agents'
import { useUpdateAgent } from '@/lib/queries/agents'
import { Face } from '@/components/agent-face'
import { troubleOf } from '@/components/agent-status'
import { useSignOut } from '@/features/auth/api'
import { addHut, isPhone, openHut, rememberHut, savedHuts, type Hut as SavedHut } from '@/lib/native'
import { useMe, useOwner } from '@/lib/queries/people'
import { useConnections } from '@/lib/queries/connections'
import { chipMarks } from '@/config/catalog'
import { UpdateEverything } from '@/features/settings/components/update-pill'
import { ago, personName } from '@/lib/format'
import { PHONE, useMedia } from '@/lib/media'
import { navigate, open, usePath } from '@/lib/router'
import { useHighlighted } from '@/lib/highlight'
import { toast, toastError } from '@/lib/toast'
import { useInboxCount } from '@/features/inbox/count'
import { useShareAsTemplate } from '@/features/templates/api'
import { Orb } from '@/components/orb'
import { cn } from '@/lib/utils'
import { agentWorking, useAgentsLive } from '@/lib/thread-live'
import { LIFTED, SidebarThreads, useNeedsYou } from '@/features/threads/components/thread-list'



export type Contact = { agent: OpenHutAgent; threads: SourcedThread[]; end?: SourcedThread['ends'][number]; failed?: boolean; last?: string }

export function Sidebar({ contacts, activeId, collapsed, onCollapse, onNew }: {
  contacts: Contact[] | undefined; activeId: string | undefined; collapsed: boolean; onCollapse: () => void; onNew: () => void
}) {
  const phone = useMedia(PHONE)
  const tasks = /^\/tasks(\/|$)/.test(usePath())
  return <aside className={cn('pushable still shrink-0 overflow-hidden border-r-[0.5px] border-hair transition-[width] duration-[240ms] ease-(--ease-spring)', collapsed ? 'w-[52px]' : SIDEBAR.width, contacts?.length === 0 ? 'phone:hidden' : 'phone:w-full phone:border-r-0', GLASS)}>
    {collapsed ? <Rail contacts={contacts} activeId={activeId} tasks={tasks} onExpand={onCollapse} onNew={onNew} /> : <div className={cn('flex h-full flex-col phone:w-full animate-[fadein_160ms_ease-out]', SIDEBAR.width)}>
    <div className={cn('flex shrink-0 items-center gap-1', SIDEBAR.header)}>
      <span className="flex min-w-0 items-center gap-2 pl-1.5"><Mark className="size-[22px]" /><Company /></span>
      <span className="ml-auto flex gap-0.5">
        <Tooltip label="New thread"><a href={NEW_THREAD_PATH} aria-label="New thread" className={ICON_BUTTON}><I icon={PencilEdit02Icon} size={16} /></a></Tooltip>
        <Button type="button" variant="bare" className={cn(ICON_BUTTON, 'phone:hidden')} aria-label="Hide sidebar" title="Hide sidebar ⌘\" onClick={onCollapse}><I icon={SidebarLeftIcon} size={16} /></Button>
      </span>
    </div>
    <nav className={cn('no-scrollbar flex min-h-0 flex-1 flex-col overflow-auto', SIDEBAR.nav)}>
      <InboxRow />
      <SidebarSection title="Agents" className="mt-3"
        add={<>
          <Tooltip label="From a template"><Button type="button" variant="bare" aria-label="From a template" onClick={() => open('templates')} className={cn(SIDEBAR.sectionButton, HOVER)}><I icon={GridViewIcon} size={16} /></Button></Tooltip>
          <Tooltip label="New agent"><Button type="button" variant="bare" aria-label="New agent" onClick={onNew} className={cn(SIDEBAR.sectionButton, HOVER)}><I icon={PlusSignIcon} size={16} /></Button></Tooltip>
        </>} />
      {!!contacts?.length && <div className={SIDEBAR.rows}>
      {contacts.map(({ agent, threads, end, failed, last }) => <AgentRow key={agent.id} agent={agent} threads={threads} end={end} failed={failed} last={last} active={agent.id === activeId} phone={phone} />)}
      </div>}
      {contacts?.length === 0 && <Button type="button" variant="bare" onClick={onNew} className={cn('grid h-auto w-full grid-cols-[40px_1fr] items-center gap-3 rounded-lg px-2.5 py-2 text-left font-normal text-inherit', HOVER)}>
        <span className="grid size-10 place-items-center rounded-[24%] border-[1.5px] border-dashed border-mute-2 text-mute"><I icon={PlusSignIcon} size={16} /></span>
        <span className="grid min-w-0 gap-0.5"><span className="truncate text-[14px] font-semibold">New agent</span><span className="truncate text-[13px] text-body">Make your first agent</span></span>
      </Button>}
      {!!contacts?.length && <SidebarThreads />}
    </nav>
    <footer className={cn('flex shrink-0 flex-col items-start gap-2', SIDEBAR.footer)}>
      <UpdateEverything />
      <div className="flex w-full items-center gap-1">
        <You />
        <a href="/connections" className={cn(SURFACE, 'flex min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium phone:justify-center phone:rounded-full phone:font-semibold', SIDEBAR.footerPill)}>
          <ConnectedMarks />
        </a>
        <Tooltip label="Tasks"><a href="/tasks" aria-label="Tasks" aria-current={tasks ? 'page' : undefined} className={cn(SURFACE, 'grid shrink-0 place-items-center rounded-lg', SIDEBAR.footerButton, tasks && PICKED)}><I icon={KanbanIcon} size={17} /></a></Tooltip>
        <Gear />
      </div>
    </footer>
    </div>}
  </aside>
}

function InboxRow() {
  const active = usePath() === INBOX_PATH
  const count = useInboxCount()
  return <a href={INBOX_PATH} aria-current={active ? 'page' : undefined} className={cn('row mt-1 flex h-9 shrink-0 items-center gap-3 rounded-lg px-2.5 text-inherit no-underline phone:h-12 phone:rounded-2xl', HOVER, active && PICKED)}>
    <span className="grid w-10 shrink-0 place-items-center text-body"><I icon={InboxIcon} size={20} /></span>
    <span className={cn('min-w-0 flex-1 truncate', SIDEBAR.name, active && SIDEBAR.nameActive)}>Inbox</span>
    {count > 0 && <span className={cn('shrink-0', SIDEBAR.meta)}>{count}<span className="sr-only"> need you</span></span>}
  </a>
}

function RailInbox() {
  const active = usePath() === INBOX_PATH
  const count = useInboxCount()
  return <Tooltip label={count ? `Inbox · ${count}` : 'Inbox'} side="right"><a href={INBOX_PATH} aria-label={count ? `Inbox, ${count} need you` : 'Inbox'} aria-current={active ? 'page' : undefined} className={cn(RAIL_ICON, 'relative', active && PICKED)}>
    <I icon={InboxIcon} size={18} />
    {count > 0 && <span className="absolute -top-0.5 -right-1 grid h-4 min-w-4 place-items-center rounded-full bg-wait px-1 text-[10.5px]/[1] font-semibold text-white tabular-nums">{count}</span>}
  </a></Tooltip>
}

const RAIL_ICON = cn(ICON_BUTTON, 'size-9 rounded-[10px]')

function Rail({ contacts, activeId, tasks, onExpand, onNew }: { contacts: Contact[] | undefined; activeId: string | undefined; tasks: boolean; onExpand: () => void; onNew: () => void }) {
  const connections = usePath().startsWith('/connections')
  return <nav aria-label="Agents" className="flex h-full w-[52px] flex-col items-center gap-2 px-2 pt-1 pb-3 animate-[fadein_160ms_ease-out]">
    <Tooltip label="Open sidebar ⌘\" side="right"><Button type="button" variant="bare" aria-label="Open sidebar" onClick={onExpand} className={cn(RAIL_ICON, 'group/logo')}>
      <span className="group-hover/logo:hidden group-focus-visible/logo:hidden"><Mark className="size-6" /></span>
      <I icon={SidebarLeftIcon} size={18} className="hidden group-hover/logo:block group-focus-visible/logo:block" />
    </Button></Tooltip>
    <Tooltip label="New agent" side="right"><Button type="button" variant="bare" aria-label="New agent" onClick={onNew} className={RAIL_ICON}><I icon={PlusSignIcon} size={18} /></Button></Tooltip>
    <RailInbox />
    <div className="no-scrollbar flex min-h-0 w-full flex-col items-center gap-1 overflow-y-auto border-t-[0.5px] border-hair pt-2">
      {contacts?.map(({ agent, threads }) => <Tooltip key={agent.id} label={agent.name} side="right"><a href={agentPath({ agentId: agent.id })} aria-label={agent.name} aria-current={agent.id === activeId ? 'page' : undefined}
        className={cn(RAIL_ICON, agent.id === activeId && PICKED)}><AgentMark agent={agent} threads={threads} size={32} /></a></Tooltip>)}
      {!!contacts?.length && <RailThreads onExpand={onExpand} />}
    </div>
    <div className="mt-auto flex flex-col items-center gap-1 pt-2">
      <Tooltip label="Tasks" side="right"><a href="/tasks" aria-label="Tasks" aria-current={tasks ? 'page' : undefined} className={cn(RAIL_ICON, tasks && PICKED)}><I icon={KanbanIcon} size={18} /></a></Tooltip>
      <Tooltip label="Apps" side="right"><a href="/connections" aria-label="Apps" aria-current={connections ? 'page' : undefined} className={cn(RAIL_ICON, connections && PICKED)}><I icon={GridViewIcon} size={18} /></a></Tooltip>
      <Tooltip label="Settings" side="right"><a href="/settings/general" aria-label="Settings" className={RAIL_ICON}><I icon={Settings02Icon} size={18} /></a></Tooltip>
    </div>
  </nav>
}

function RailThreads({ onExpand }: { onExpand: () => void }) {
  const needs = useNeedsYou()
  return <div className="mt-1 flex w-full shrink-0 justify-center border-t-[0.5px] border-hair pt-2"><Tooltip label={needs ? `Threads · ${needs} need${needs === 1 ? 's' : ''} you` : 'Threads'} side="right"><Button type="button" variant="bare" aria-label="Threads" onClick={onExpand} className={cn(RAIL_ICON, 'relative')}>
    <I icon={MessageMultiple01Icon} size={18} />
    {needs > 0 && <span className="absolute -top-0.5 -right-1 grid h-4 min-w-4 place-items-center rounded-full bg-wait px-1 text-[10.5px]/[1] font-semibold text-white tabular-nums">{needs}</span>}
  </Button></Tooltip></div>
}

function Company() {
  const name = companyName(useMe().data?.website)
  return <span className="truncate text-[14px]/[20px] font-medium text-ink">{name}</span>
}

export function companyName(website: string | null | undefined): string {
  if (!website) return 'OpenHut'
  const host = website.replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/:?#]/)[0]
  const label = host.split('.')[0] ?? ''
  return label ? label[0].toUpperCase() + label.slice(1) : 'OpenHut'
}

function Mark({ className }: { className: string }) {
  return <HutMark website={useMe().data?.website} className={className} />
}

function HutMark({ website, className }: { website: string | null | undefined; className: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (!website || failed === website) return <Hut className={className} />
  return <img src={`https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&size=128&url=${encodeURIComponent(website)}`} alt="" onError={() => setFailed(website)} onLoad={(event) => { if (event.currentTarget.naturalWidth < 32) setFailed(website) }} className={cn('block shrink-0 rounded-[6px] object-contain', className)} />
}

function AgentMark({ agent, threads, size }: { agent: OpenHutAgent; threads: SourcedThread[]; size: number }) {
  const live = useAgentsLive().get(agent.id)
  const working = agentWorking(live)
  const waiting = live?.activity === 'waiting' || threads.some((each) => each.waiting)
  return <span className={cn('relative grid shrink-0 place-items-center', !agent.online && 'opacity-45')}>
    <Face agent={agent} size={size} />
    {waiting && !working && <i role="img" aria-label="Waiting on you" title="Waiting on you" className="absolute right-0 bottom-0 size-2.5 rounded-full bg-wait" />}
  </span>
}

function AgentRow({ agent, threads, end, failed = false, last, active, phone }: { agent: OpenHutAgent; threads: SourcedThread[]; end?: SourcedThread['ends'][number]; failed?: boolean; last?: string; active: boolean; phone: boolean }) {
  const trouble = agent.online ? troubleOf(agent) : 'Offline'
  const at = end?.at ?? last
  const fresh = useHighlighted(agent.id)
  const busy = agentWorking(useAgentsLive().get(agent.id)) || threads.some((each) => each.turns.some((turn) => turn.agentId === agent.id))
  const stopped = agent.wanted === 'stopped'
  return <RowMenu agent={agent}><a href={agentPath({ agentId: agent.id })} aria-current={active ? 'page' : undefined}
    className={cn('row flex w-full shrink-0 items-center rounded-lg text-left text-inherit no-underline data-popup-open:bg-picked phone:rounded-2xl', LIFTED, SIDEBAR.agentRow, HOVER, fresh && 'animate-[arrive_2.4s_ease-out]', !phone && active && PICKED)}
    title={trouble}>
    <AgentMark agent={agent} threads={threads} size={SIDEBAR.agentFace} />
    <span className={cn('min-w-0 flex-1 truncate', SIDEBAR.name, active && SIDEBAR.nameActive, (!agent.online || stopped) && 'text-mute', agent.online && !stopped && trouble && 'text-fail')}>{agent.name}</span>
    {busy && <span role="img" aria-label="Working" title="Working" className="mr-1 size-2 shrink-0 rounded-full bg-hue-blue phone:hidden" />}{busy && <span role="img" aria-label="Working" title="Working" className="hidden shrink-0 phone:flex"><Orb state="solving" size={16} /></span>}
    {!busy && stopped && <span className={cn('shrink-0', SIDEBAR.meta)}>Stopped</span>}
    {!busy && !stopped && failed && <span role="img" aria-label="Failed" title="Failed" className="flex shrink-0 text-fail"><I icon={AlertCircleIcon} size={15} /></span>}
    {!busy && !stopped && !failed && at && <time dateTime={at} className={cn('shrink-0', SIDEBAR.meta)}>{ago(at)}<span className="hidden phone:inline"> ago</span></time>}
  </a></RowMenu>
}

function RowMenu({ agent, children }: { agent: OpenHutAgent; children: ReactElement }) {
  const update = useUpdateAgent(agent.id)
  const remove = useDeleteAgent(agent.id)
  const share = useShareAsTemplate()
  const [deleting, setDeleting] = useState(false)
  const running = agent.wanted === 'running'
  return <>
    <LongPressMenu menu={<>
      <DropdownMenuItem onClick={() => navigate(agentPath({ agentId: agent.id }))}><I icon={Message01Icon} size={16} />Open chat</DropdownMenuItem>
      {agent.canEdit && <DropdownMenuItem disabled={!agent.online} onClick={() => navigate(agentPath({ agentId: agent.id, dialog: 'customize' }))}><I icon={PencilEdit02Icon} size={16} />Customize</DropdownMenuItem>}
      {agent.canEdit && <DropdownMenuItem onClick={() => share.mutate(agent, { onSuccess: () => toast('Shared as a template', 'Your team finds it in Templates.'), onError: toastError })}><I icon={Share08Icon} size={16} />Share as template</DropdownMenuItem>}
      {agent.canEdit && <DropdownMenuItem onClick={() => update.mutate({ featured: !agent.featured }, { onError: toastError })}><I icon={StarIcon} size={16} />{agent.featured ? 'Unfeature' : 'Feature'}</DropdownMenuItem>}
      {agent.canEdit && <DropdownMenuItem disabled={!agent.online} onClick={() => update.mutate({ wanted: running ? 'stopped' : 'running' }, { onError: toastError })}><I icon={running ? StopIcon : PlayIcon} size={16} />{running ? 'Stop' : 'Start'}</DropdownMenuItem>}
      {agent.canEdit && agent.canManage && <DropdownMenuItem variant="destructive" disabled={!agent.online} onClick={() => setDeleting(true)}><I icon={Delete02Icon} size={16} />Delete…</DropdownMenuItem>}
    </>}>{children}</LongPressMenu>
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} question={`Delete ${agent.name}?`} detail="Its chats, memory and skills go with it." action="Delete" onConfirm={() => remove.mutate(undefined, { onError: toastError })} />
  </>
}

function Gear() {
  return <a href={useMedia(PHONE) ? '/settings' : '/settings/general'} aria-label="Settings" title="Settings" className={cn(SURFACE, SIDEBAR.footerButton, 'grid shrink-0 place-items-center rounded-lg')}><I icon={Settings02Icon} size={17} /></a>
}

function ConnectedMarks() {
  const { shown, more } = chipMarks(useConnections().data?.map((connection) => connection.kind) ?? [])
  if (!shown.length) return <><I icon={PlusSignIcon} size={15} className="text-mute" /><span className="truncate" title="Connect apps">Apps</span></>
  return <>
    <span className="truncate" title="Your connected apps">Apps</span>
    <span className="ml-auto flex shrink-0 items-center gap-1">{shown.map((kind) => <Glyph key={kind} name={kind} size={14} />)}{more > 0 && <span className="text-[11.5px] font-normal text-mute">+{more}</span>}</span>
  </>
}

const YOU_MENU = 'w-[calc(100vw-16px)] min-w-0 max-w-none rounded-[22px] border border-hair p-2 shadow-[0_6px_18px_oklch(0%_0_0/.06),0_1px_1px_oklch(0%_0_0/.05)] phone:rounded-[22px] pointer-coarse:p-2'
const YOU_ROW = 'h-11 gap-2 rounded-xl px-3 text-[16px] [&_svg]:size-[18px] phone:rounded-xl'

function You() {
  const email = useOwner()
  const me = useMe().data
  const name = me?.user.name || personName(email)
  const signOut = useSignOut()
  const [asking, setAsking] = useState(false)
  const [huts, setHuts] = useState<SavedHut[]>([])
  const website = me?.website ?? null
  useEffect(() => {
    if (!isPhone() || !me) return
    void rememberHut({ origin: location.origin, name: companyName(website), website }).then(savedHuts).then(setHuts)
  }, [me, website])
  const label = (hut: { origin: string; name: string }) => huts.filter((each) => each.name === hut.name).length > 1 ? `${hut.name} (${new URL(hut.origin).hostname})` : hut.name
  const here = label({ origin: location.origin, name: companyName(website) })
  const next = huts.find((hut) => hut.origin !== location.origin)
  const out = () => signOut.mutateAsync(undefined)
  return <>
  <ConfirmDialog open={asking} onOpenChange={setAsking} question={next ? `Sign out of ${here}?` : 'Sign out?'} detail={next ? `You\u2019ll stay signed in to ${label(next)}, and it opens next.` : 'To sign in again, scan a new code from Settings\u00a0› Phone on your computer.'} action="Sign out" onConfirm={out} />
  <DropdownMenu>
    <DropdownMenuTrigger render={<Button type="button" variant="bare" aria-label={`You: ${name}`} title={name} className={cn(SURFACE, 'relative grid size-10 shrink-0 place-items-center rounded-lg phone:size-11')} />}>
      <PersonFace name={name} email={email} size={24} />
    </DropdownMenuTrigger>
    {isPhone() ? <DropdownMenuContent side="top" align="start" sideOffset={8} edge={8} className={YOU_MENU}>
      <div className="flex h-11 items-center gap-2 px-3"><span className="grid w-[18px] shrink-0 place-items-center"><PersonFace name={name} email={email} size={18} /></span><span className="grid min-w-0 leading-tight"><span className="truncate text-[16px]/[20px] font-medium">{name}</span><span className="truncate text-[13px]/[17px] text-mute">{email}</span></span></div>
      <div className="-mx-1 my-1 h-px bg-hair" />
      <div className="flex flex-col">
        {huts.map((hut) => <DropdownMenuItem key={hut.origin} className={cn(YOU_ROW, hut.origin === location.origin && 'bg-hover')} onClick={() => { if (hut.origin !== location.origin) void openHut(hut.origin) }}>
          <HutMark website={hut.website} className="size-[18px]" />
          <span className="min-w-0 truncate">{hut.name}</span>
          <span className="ml-auto flex min-w-0 shrink items-center gap-2 pl-2">
            {(hut.origin !== location.origin || huts.some((each) => each.origin !== hut.origin && each.name === hut.name)) && <span className="min-w-0 truncate text-[13px] text-mute">{new URL(hut.origin).host}</span>}
            {hut.origin === location.origin && <I icon={Tick02Icon} size={16} className="shrink-0 text-ink" />}
          </span>
        </DropdownMenuItem>)}
        <DropdownMenuItem className={YOU_ROW} onClick={addHut}><I icon={PlusSignIcon} size={18} />Add a hut</DropdownMenuItem>
      </div>
      <div className="-mx-1 my-1 h-px bg-hair" />
      <div className="flex flex-col">
        <DropdownMenuItem variant="destructive" className={YOU_ROW} disabled={signOut.isPending} onClick={() => setAsking(true)}><I icon={Logout01Icon} size={18} />{`Sign out of ${here}`}</DropdownMenuItem>
      </div>
    </DropdownMenuContent> : <DropdownMenuContent side="top" align="start">
      <div className="flex items-center gap-2 px-2 py-1.5"><PersonFace name={name} email={email} size={20} /><span className="grid min-w-0 leading-tight"><span className="truncate text-sm font-medium">{name}</span><span className="truncate text-xs text-mute">{email}</span></span></div>
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={signOut.isPending} onClick={out}><I icon={Logout01Icon} />Sign out</DropdownMenuItem>
    </DropdownMenuContent>}
  </DropdownMenu>
  </>
}
