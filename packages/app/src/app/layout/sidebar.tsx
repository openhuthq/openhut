import { useState, type ReactElement } from 'react'
import { Delete02Icon, GridViewIcon, StarIcon, KanbanIcon, Logout01Icon, Message01Icon, MessageMultiple01Icon, PencilEdit02Icon, PlayIcon, PlusSignIcon, Settings02Icon, Share08Icon, SidebarLeftIcon, StopIcon } from '@hugeicons/core-free-icons'
import type { OpenHutAgent } from '@/lib/openhut'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, LongPressMenu } from '@/components/ui/dropdown-menu'
import { ConfirmDialog } from '@/components/confirm-button'
import { Glyph } from '@/components/glyph'
import { Hut } from '@/components/hut'
import { GLASS, HOVER, I, ICON_BUTTON, PICKED, SURFACE } from '@/components/kit'
import { PersonFace } from '@/components/custom/person-face'
import { agentPath } from '@/config/paths'
import type { SourcedThread } from '@/lib/places'
import { AGENT_ORB, Orb } from '@/components/orb'
import { useDeleteAgent } from '@/features/agents/api/agents'
import { useUpdateAgent } from '@/lib/queries/agents'
import { Face } from '@/components/agent-face'
import { troubleOf } from '@/components/agent-status'
import { useSignOut } from '@/features/auth/api'
import { useMe, useOwner } from '@/lib/queries/people'
import { useConnections } from '@/lib/queries/connections'
import { chipMarks } from '@/config/catalog'
import { UpdateEverything } from '@/features/settings/components/update-pill'
import { ago, personName } from '@/lib/format'
import { PHONE, useMedia } from '@/lib/media'
import { navigate, open, usePath } from '@/lib/router'
import { useHighlighted } from '@/lib/highlight'
import { toast, toastError } from '@/lib/toast'
import { useShareAsTemplate } from '@/features/templates/api'
import { cn } from '@/lib/utils'
import { agentWorking, useAgentsLive } from '@/lib/thread-live'
import { previewOf } from '@/features/agents/progress'
import { SidebarThreads, useNeedsYou } from '@/features/threads/components/thread-list'

const ROUND = 'float phone:size-10 phone:rounded-full phone:bg-card phone:text-ink'


export type Contact = { agent: OpenHutAgent; threads: SourcedThread[] }

export function Sidebar({ contacts, activeId, collapsed, onCollapse, onNew }: {
  contacts: Contact[] | undefined; activeId: string | undefined; collapsed: boolean; onCollapse: () => void; onNew: () => void
}) {
  const phone = useMedia(PHONE)
  const tasks = /^\/tasks(\/|$)/.test(usePath())
  const featured = contacts?.filter(({ agent }) => agent.featured) ?? []
  const rest = contacts?.filter(({ agent }) => !agent.featured) ?? []
  return <aside className={cn('pushable still shrink-0 overflow-hidden border-r-[0.5px] border-hair transition-[width] duration-[240ms] ease-(--ease-spring)', collapsed ? 'w-[52px]' : 'w-[256px]', contacts?.length === 0 ? 'phone:hidden' : 'phone:w-full phone:border-r-0', GLASS)}>
    {collapsed ? <Rail contacts={contacts} activeId={activeId} tasks={tasks} onExpand={onCollapse} onNew={onNew} /> : <div className="flex h-full w-[256px] flex-col phone:w-full animate-[fadein_160ms_ease-out]">
    <div className={cn('flex h-[44px] shrink-0 items-center gap-1.5 pr-3 pl-[18px] phone:h-16 phone:px-4')}>
      <h2 className="m-0 flex items-center gap-2 pl-1 text-[15px]/[20px] font-semibold text-ink phone:hidden"><Mark className="size-[22px]" />Agents</h2>
      <a href="/settings/general" aria-label="Settings" className={cn(ICON_BUTTON, ROUND, 'hidden phone:grid')}><I icon={Settings02Icon} size={20} /></a>
      <span className="ml-auto flex gap-1.5">
        <Button type="button" variant="bare" className={cn(ICON_BUTTON, 'phone:hidden')} aria-label="Hide sidebar" title="Hide sidebar ⌘\" onClick={onCollapse}><I icon={SidebarLeftIcon} size={16} /></Button>
        <Tooltip label="Templates"><Button type="button" variant="bare" className={cn(ICON_BUTTON, 'phone:hidden')} aria-label="Templates" onClick={() => open('templates')}><I icon={GridViewIcon} size={16} /></Button></Tooltip>
        <Button type="button" variant="bare" className={cn(ICON_BUTTON, ROUND)} aria-label="New agent" title="New agent" onClick={onNew}><I icon={PlusSignIcon} size={phone ? 20 : 16} /></Button>
      </span>
    </div>
    <h1 className="m-0 hidden px-5 pt-1 pb-3 text-[32px]/[1.1] font-bold tracking-[-.02em] phone:block">Agents</h1>
    <nav className="no-scrollbar flex min-h-0 flex-col gap-0.5 overflow-auto px-2 pt-1 phone:gap-0">
      {!!featured.length && <div className="flex flex-wrap justify-center gap-1 pb-0.5">
      {featured.map(({ agent, threads }) => <AgentTile key={agent.id} agent={agent} threads={threads} active={agent.id === activeId} />)}
      </div>}
      {!!rest.length && <div className="flex flex-col gap-0.5 phone:gap-0">
      {rest.map(({ agent, threads }) => <AgentRow key={agent.id} agent={agent} threads={threads} active={agent.id === activeId} phone={phone} />)}
      </div>}
      {contacts?.length === 0 && <Button type="button" variant="bare" onClick={onNew} className={cn('grid h-auto w-full grid-cols-[40px_1fr] items-center gap-3 rounded-lg px-2.5 py-2 text-left font-normal text-inherit', HOVER)}>
        <span className="grid size-10 place-items-center rounded-[24%] border-[1.5px] border-dashed border-mute-2 text-mute"><I icon={PlusSignIcon} size={16} /></span>
        <span className="grid min-w-0 gap-0.5"><span className="truncate text-[14px] font-semibold">New agent</span><span className="truncate text-[13px] text-body">Make your first agent</span></span>
      </Button>}
      {!!contacts?.length && <SidebarThreads />}
    </nav>
    <footer className="mt-auto flex flex-col items-start gap-2 px-3 pt-2 pb-3">
      <UpdateEverything />
      <div className="flex w-full items-center gap-1.5">
        <You />
        <a href="/connections" className={cn(SURFACE, 'flex h-10 min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium')}>
          <ConnectedMarks />
        </a>
        <Tooltip label="Tasks"><a href="/tasks" aria-label="Tasks" aria-current={tasks ? 'page' : undefined} className={cn(SURFACE, 'grid phone:hidden size-10 shrink-0 place-items-center rounded-lg', tasks && PICKED)}><I icon={KanbanIcon} size={17} /></a></Tooltip>
        <Gear />
      </div>
    </footer>
    </div>}
  </aside>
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

function Mark({ className }: { className: string }) {
  const website = useMe().data?.website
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
    {working && <span className="absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full bg-card shadow-[0_0_0_1px_var(--hair)]"><Orb state={AGENT_ORB[live?.threads.find((each) => each.agent.state !== 'idle')?.agent.state ?? 'working']} size={14} label="Working" /></span>}
    {waiting && !working && <i role="img" aria-label="Waiting on you" title="Waiting on you" className="absolute right-0 bottom-0 size-2.5 rounded-full bg-wait" />}
  </span>
}

function AgentRow({ agent, threads, active, phone }: { agent: OpenHutAgent; threads: SourcedThread[]; active: boolean; phone: boolean }) {
  const trouble = agent.online ? troubleOf(agent) : 'Offline'
  const preview = previewOf({ agent, threads })
  const fresh = useHighlighted(agent.id)
  return <RowMenu agent={agent}><a href={agentPath({ agentId: agent.id })} aria-current={active ? 'page' : undefined}
    className={cn('row flex h-8 w-full shrink-0 items-center gap-2.5 rounded-lg px-2 text-left text-inherit no-underline data-popup-open:bg-picked phone:rounded-2xl', HOVER, fresh && 'animate-[arrive_2.4s_ease-out]', !phone && active && PICKED)}
    title={trouble}>
    <span className="flex w-8 shrink-0 justify-center"><AgentMark agent={agent} threads={threads} size={26} /></span>
    <span className={cn('min-w-0 flex-1 truncate text-[14px]/[20px] font-medium', !agent.online && 'text-mute', agent.online && trouble && 'text-fail')}>{agent.name}</span>
    {preview.at && <time dateTime={preview.at} className="shrink-0 text-[12.5px] text-mute tabular-nums">{ago(preview.at)}</time>}
  </a></RowMenu>
}

function AgentTile({ agent, threads, active }: { agent: OpenHutAgent; threads: SourcedThread[]; active: boolean }) {
  const fresh = useHighlighted(agent.id)
  const trouble = agent.online ? troubleOf(agent) : 'Offline'
  return <RowMenu agent={agent}><a href={agentPath({ agentId: agent.id })} aria-current={active ? 'page' : undefined} title={trouble}
    className={cn('flex min-w-[calc((100%-8px)/3)] max-w-full flex-col items-center gap-1.5 rounded-[10px] px-1 pt-2 pb-1.5 text-inherit no-underline data-popup-open:bg-picked', HOVER, fresh && 'animate-[arrive_2.4s_ease-out]', active && PICKED)}>
    <span className="relative grid place-items-center">
      <AgentMark agent={agent} threads={threads} size={56} />
      {agent.profile === 'egghead' && <span role="img" aria-label="From profile: Chief of Staff" className="absolute -top-0.5 -right-1.5 grid size-5 place-items-center rounded-full bg-wait text-white shadow-[0_0_0_2.5px_var(--sidebar)]"><I icon={StarIcon} size={11} className="[&_path]:fill-current" /></span>}
    </span>
    <span className={cn('w-full truncate text-center text-[13px]/[18px] font-medium text-ink', !agent.online && 'text-mute', agent.online && trouble && 'text-fail')}>{agent.name}</span>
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
  return <a href="/settings/general" aria-label="Settings" title="Settings" className={cn(SURFACE, 'grid phone:hidden size-10 shrink-0 place-items-center rounded-lg')}><I icon={Settings02Icon} size={17} /></a>
}

function ConnectedMarks() {
  const { shown, more } = chipMarks(useConnections().data?.map((connection) => connection.kind) ?? [])
  if (!shown.length) return <><I icon={PlusSignIcon} size={15} className="text-mute" /><span className="truncate" title="Connect apps">Apps</span></>
  return <>
    <span className="truncate" title="Your connected apps">Apps</span>
    <span className="ml-auto flex shrink-0 items-center gap-1">{shown.map((kind) => <Glyph key={kind} name={kind} size={14} />)}{more > 0 && <span className="text-[11.5px] font-normal text-mute">+{more}</span>}</span>
  </>
}

function You() {
  const email = useOwner()
  const name = personName(email)
  const signOut = useSignOut()
  return <DropdownMenu>
    <DropdownMenuTrigger render={<Button type="button" variant="bare" aria-label={`You: ${name}`} title={name} className={cn(SURFACE, 'relative grid size-10 shrink-0 place-items-center rounded-lg')} />}>
      <PersonFace name={name} email={email} size={24} />
    </DropdownMenuTrigger>
    <DropdownMenuContent side="top" align="start" className="flex w-[260px] flex-col gap-0.5 rounded-lg p-1.5 shadow-menu">
      <div className="flex items-center gap-2.5 px-2 py-1.5"><PersonFace name={name} email={email} size={28} /><span className="grid min-w-0 leading-tight"><span className="truncate text-[13px] font-medium">{name}</span><span className="truncate text-[11.5px] text-mute">{email}</span></span></div>
      <DropdownMenuSeparator />
      <DropdownMenuItem className="h-8 gap-2.5 px-2 text-[13px]" disabled={signOut.isPending} onClick={() => signOut.mutate(undefined, { onError: toastError })}><I icon={Logout01Icon} size={15} className="text-mute" />Sign out</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
}
