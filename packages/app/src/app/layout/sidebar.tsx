import { useEffect, useState, type ReactElement, type ReactNode } from 'react'
import { Delete02Icon, InboxIcon, KanbanIcon, Tick02Icon, Logout01Icon, Message01Icon, PencilEdit02Icon, PinIcon, PinOffIcon, PlayIcon, PlusSignIcon, Settings02Icon, Share08Icon, StopIcon, ArrowDown02Icon, UserAdd01Icon, UserGroupIcon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import type { OpenHutAgent } from '@/lib/openhut'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { HoverCard } from '@/components/ui/hover-card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, LongPressMenu } from '@/components/ui/dropdown-menu'
import { StatusMark, type Mark } from '@/components/status-mark'
import { ConfirmDialog } from '@/components/confirm-button'
import { Hut } from '@/components/hut'
import { useResizable } from '@/components/resize-handle'
import { ConvoRow, SIDEBAR_WIDTH, UnreadDot, WorkingRing } from '@/components/sidebar-row'
import { GLASS, HOVER, I, PICKED } from '@/components/kit'
import { PersonFace } from '@/components/custom/person-face'
import { agentPath, INBOX_PATH, NEW_THREAD_PATH, threadRoute } from '@/config/paths'
import type { SourcedThread } from '@/lib/places'
import { useDeleteAgent } from '@/features/agents/api/agents'
import { useUpdateAgent } from '@/lib/queries/agents'
import { Face } from '@/components/agent-face'
import { troubleOf } from '@/components/agent-status'
import { useSignOut } from '@/features/auth/api'
import { addHut, isPhone, openHut, rememberHut, savedHuts, type Hut as SavedHut } from '@/lib/native'
import { useMe, useOwner } from '@/lib/queries/people'
import { UpdateEverything } from '@/features/settings/components/update-pill'
import { personName } from '@/lib/format'
import { moreBelow } from '@/lib/more-below'
import { navigate, open, usePath } from '@/lib/router'
import { toast, toastError } from '@/lib/toast'
import { useInboxCount } from '@/features/inbox/count'
import { useShareAsTemplate } from '@/features/templates/api'
import { cn } from '@/lib/utils'
import { agentWorking, useAgentsLive, type LiveAgentBoard } from '@/lib/thread-live'
import { openThreadId, ThreadFaces } from '@/features/threads/components/thread-list'
import { useThreads } from '@/features/threads/api/threads'
import { repliedAt, shownTitle, unread } from '@/features/threads/sidebar'
import { pinned } from '@/app/layout/sidebar-order'

export type Contact = { agent: OpenHutAgent; threads: SourcedThread[]; main?: SourcedThread; preview: string }

const RAISED = 'border-[0.5px] border-solid border-hair bg-card text-ink no-underline shadow-lift hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_4%)]'
const HEAD_BUTTON = cn(RAISED, 'relative grid size-8 shrink-0 place-items-center rounded-lg p-0')

export function Sidebar({ contacts, activeId, collapsed, onNew }: {
  contacts: Contact[] | undefined; activeId: string | undefined; collapsed: boolean; onNew: () => void
}) {
  const path = usePath()
  const threadId = openThreadId(path)
  const boards = useAgentsLive()
  const all = contacts ?? []
  const spaces = (useThreads().data ?? []).filter((thread) => thread.origin?.space && !thread.archived).sort((one, other) => Date.parse(repliedAt(other)) - Date.parse(repliedAt(one)))
  const inSpace = spaces.some((thread) => thread.id === threadId)
  const pins = pinned(all)
  const loose = all.filter((contact) => !pins.includes(contact)).sort((one, other) => Date.parse(lastAt(other)) - Date.parse(lastAt(one)))
  const edges = useEdges()
  const size = useResizable({ key: 'openhut.sidebarWidth', label: 'Resize sidebar', min: 220, room: 560, edge: 'right' })
  if (collapsed) return <aside aria-label="Agents" className={cn('pushable still relative flex w-14 shrink-0 flex-col items-center overflow-hidden border-r-[0.5px] border-hair pt-[52px] pb-3 transition-[width] duration-[300ms] ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none', GLASS)}>
    <nav aria-label="Agents" className="no-scrollbar flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto py-2">
      {[...pins, ...loose].map((contact) => <RailAgent key={contact.agent.id} contact={contact} board={boards.get(contact.agent.id)} active={contact.agent.id === activeId && !inSpace} />)}
      {spaces.map((thread) => { const names = thread.members.flatMap((id) => all.find(({ agent }) => agent.id === id)?.agent.name ?? [])
        return <HoverCard key={thread.id} offset={8} card={<RailCard face={<ThreadFaces ids={thread.members} size={24} />} name={shownTitle(thread.title)} line={names.join(', ')} />}><a href={threadRoute({ agentId: thread.agentId, threadId: thread.id })} aria-label={shownTitle(thread.title)} aria-current={thread.id === threadId ? 'page' : undefined}
          className={cn('grid size-11 shrink-0 place-items-center rounded-[10px]', HOVER, thread.id === threadId && PICKED)}><ThreadFaces ids={thread.members} size={36} /></a></HoverCard> })}
    </nav>
    <You />
  </aside>
  return <aside style={size.style} className={cn('pushable still relative shrink-0 overflow-hidden border-r-[0.5px] border-hair transition-[width] duration-[300ms] ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none', size.sized ? 'w-(--resized)' : SIDEBAR_WIDTH, size.dragging && 'transition-none', contacts?.length === 0 ? 'phone:hidden' : 'phone:w-full phone:border-r-0', GLASS)}>
    {size.handle}
    <div className={cn('flex h-full flex-col transition-opacity duration-300 starting:opacity-0 phone:w-full', size.sized ? 'w-(--resized)' : SIDEBAR_WIDTH)}>
    <div className="flex h-[60px] shrink-0 items-start gap-2 pt-3 pr-3 pl-[52px] phone:items-center phone:pt-0 phone:pl-3">
      <span className="ml-auto flex gap-2"><InboxButton /><HeadLink href="/tasks" label="Tasks" icon={KanbanIcon} /><NewMenu onAgent={all.length ? () => open('templates') : onNew} onSpace={() => navigate(`${NEW_THREAD_PATH}?space=1`)} /></span>
    </div>
    <div className="relative flex min-h-0 flex-1 flex-col">
      <nav ref={edges.ref} aria-label="Agents" className={cn('no-scrollbar flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 pb-3', edges.top && edges.bottom && 'mask-[linear-gradient(to_bottom,transparent,#000_16px,#000_calc(100%-48px),transparent)]', edges.top && !edges.bottom && 'mask-[linear-gradient(to_bottom,transparent,#000_16px)]', !edges.top && edges.bottom && 'mask-[linear-gradient(to_bottom,#000_calc(100%-48px),transparent)]')}>
        {pins.length > 0 && <div className="flex shrink-0 flex-wrap justify-center gap-1 pt-[13px] pb-4">
          {pins.map((contact) => <Tile key={contact.agent.id} contact={contact} board={boards.get(contact.agent.id)} active={contact.agent.id === activeId && !threadId} />)}
        </div>}
        {loose.map((contact) => <AgentRow key={contact.agent.id} contact={contact} board={boards.get(contact.agent.id)} active={contact.agent.id === activeId && !inSpace} />)}
        {spaces.map((thread) => <SpaceRow key={thread.id} thread={thread} names={thread.members.flatMap((id) => all.find(({ agent }) => agent.id === id)?.agent.name ?? [])} active={thread.id === threadId} />)}
      </nav>
      {edges.next && <Button type="button" variant="bare" onClick={() => edges.next?.scrollIntoView({ block: 'center', behavior: 'smooth' })}
        className="absolute bottom-2 left-1/2 flex h-[30px] -translate-x-1/2 items-center gap-1.5 rounded-full bg-unread pr-3 pl-2.5 text-[13px]/[18px] font-medium text-white shadow-[0_2px_6px_-2px_#1680f359] hover:bg-unread">
        <I icon={ArrowDown02Icon} size={14} />More unreads
      </Button>}
    </div>
    <footer className="flex shrink-0 flex-col gap-2 px-4 py-3 phone:pb-4">
      <UpdateEverything />
      <div className="flex w-full items-center gap-2.5">
        <You />
        <a href="/connections" className={cn(RAISED, 'flex h-9 min-w-0 flex-1 items-center justify-center rounded-lg px-3 text-[14px]/[20px] font-medium phone:h-11')}>Connect apps</a>
      </div>
    </footer>
    </div>
  </aside>
}

function lastAt(contact: Contact): string {
  return contact.main ? repliedAt(contact.main) : contact.agent.createdAt
}

function NewMenu({ onAgent, onSpace }: { onAgent: () => void; onSpace: () => void }) {
  return <DropdownMenu>
    <Tooltip label="New"><DropdownMenuTrigger aria-label="New" className={cn(HEAD_BUTTON, 'data-popup-open:bg-picked')}><I icon={PlusSignIcon} size={17} /></DropdownMenuTrigger></Tooltip>
    <DropdownMenuContent align="end">
      <DropdownMenuItem onClick={onAgent}><I icon={UserAdd01Icon} size={16} />New agent</DropdownMenuItem>
      <DropdownMenuItem onClick={onSpace}><I icon={UserGroupIcon} size={16} />New Space</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
}

function RailAgent({ contact, board, active }: { contact: Contact; board: LiveAgentBoard | undefined; active: boolean }) {
  const { agent } = contact
  const { line, working, waiting } = stateOf({ contact, board })
  const mark = ([[working, 'working'], [waiting, 'needs']] as const).find(([on]) => on)?.[1]
  return <HoverCard offset={8} card={<RailCard face={<Face agent={agent} size={24} snug />} name={agent.name} line={line} mark={mark} />}>
    <a href={agentPath({ agentId: agent.id })} aria-label={agent.name} aria-current={active ? 'page' : undefined}
      className={cn('relative grid size-11 shrink-0 place-items-center rounded-[10px]', HOVER, active && PICKED, !agent.online && 'opacity-45')}><Face agent={agent} size={36} snug /></a>
  </HoverCard>
}

function RailCard({ face, name, line, mark }: { face: ReactNode; name: string; line: string; mark?: Mark }) {
  return <>
    <span className="flex min-w-0 items-center gap-2">{face}<span className="truncate text-[14px]/[20px] text-ink">{name}</span></span>
    {line && <p className="m-0 flex items-start gap-1.5 text-[13px]/[18px] text-body">{mark && <StatusMark mark={mark} size={14} className="mt-0.5" />}<span className="line-clamp-2 [overflow-wrap:anywhere]">{line}</span></p>}
  </>
}

function SpaceRow({ thread, names, active }: { thread: SourcedThread; names: string[]; active: boolean }) {
  return <a href={threadRoute({ agentId: thread.agentId, threadId: thread.id })} aria-current={active ? 'page' : undefined}
    className={cn('row relative flex h-[53px] w-full shrink-0 items-center gap-2 rounded-[10px] pr-2.5 pl-[7px] text-left text-inherit no-underline', HOVER, active && PICKED)}>
    <span className="grid size-10 shrink-0 place-items-center"><ThreadFaces ids={thread.members} size={40} /></span>
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate text-[14px]/[20px] text-ink">{shownTitle(thread.title)}</span>
      <span className="truncate text-[13px]/[18px] text-body">{names.join(', ')}</span>
    </span>
    {thread.waiting && <StatusMark mark="needs" />}
  </a>
}

function useEdges() {
  const [box, ref] = useState<HTMLElement | null>(null)
  const [edges, setEdges] = useState<{ top: boolean; bottom: boolean; next: HTMLElement | undefined }>({ top: false, bottom: false, next: undefined })
  useEffect(() => {
    if (!box) return
    const check = () => {
      const bottom = box.getBoundingClientRect().bottom
      const next = [...box.querySelectorAll<HTMLElement>('[data-unread]')].find((each) => each.getBoundingClientRect().top > bottom - 24)
      setEdges({ top: box.scrollTop > 1, bottom: moreBelow(box), next })
    }
    check()
    box.addEventListener('scroll', check, { passive: true })
    const resized = new ResizeObserver(check)
    resized.observe(box)
    const changed = new MutationObserver(check)
    changed.observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-unread'] })
    return () => {
      box.removeEventListener('scroll', check)
      resized.disconnect()
      changed.disconnect()
    }
  }, [box])
  return { ref, ...edges }
}

function InboxButton() {
  const count = useInboxCount()
  return <HeadLink href={INBOX_PATH} label={count ? `Inbox · ${count}` : 'Inbox'} icon={InboxIcon} dot={count > 0} />
}

function HeadLink({ href, label, icon, dot }: { href: string; label: string; icon: IconSvgElement; dot?: boolean }) {
  const active = usePath().startsWith(href)
  return <Tooltip label={label}><a href={href} aria-label={label} aria-current={active ? 'page' : undefined} className={cn(HEAD_BUTTON, active && PICKED)}>
    <I icon={icon} size={17} />
    {dot && <i aria-hidden className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-fail shadow-[0_0_0_1.5px_var(--sidebar)]" />}
  </a></Tooltip>
}

function stateOf({ contact, board }: { contact: Contact; board: LiveAgentBoard | undefined }) {
  const working = agentWorking(board)
  const waiting = board?.activity === 'waiting' || contact.threads.some((each) => each.waiting)
  const step = board?.threads.find((each) => each.agent.step)?.agent.step
  return { working, waiting, unread: waiting || (!!contact.main && unread(contact.main)), line: working ? step || 'Working' : contact.preview }
}

function Star() {
  return <span role="img" aria-label="Chief of Staff" className="absolute right-0 bottom-0 grid size-[18px] place-items-center rounded-full bg-star text-white shadow-[0_0_0_2px_var(--sidebar)]">
    <svg viewBox="0 0 24 24" width="10" height="10" fill="currentColor" aria-hidden><path d="m12 2.5 2.9 6 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.2 1.3-6.6L2.5 9.3l6.6-.8z" /></svg>
  </span>
}

function Tile({ contact, board, active }: { contact: Contact; board: LiveAgentBoard | undefined; active: boolean }) {
  const { agent } = contact
  const { working, unread: news, line } = stateOf({ contact, board })
  const dot = news && !active
  const trouble = agent.online ? troubleOf(agent) : 'Offline'
  return <RowMenu agent={agent}><HoverCard card={<>
    <span className="flex min-w-0 items-center gap-2">
      <span className="relative flex shrink-0"><Face agent={agent} size={20} />{dot && <i aria-hidden className="absolute -right-0.5 -bottom-0.5 size-2 rounded-full bg-unread shadow-[0_0_0_1.5px_var(--card)]" />}</span>
      <span className="truncate text-[14px]/[20px] text-ink">{agent.name}</span>
    </span>
    <p className="m-0 line-clamp-2 text-[14px]/[20px] text-body [overflow-wrap:anywhere]">{line}</p>
  </>}>
    <a href={agentPath({ agentId: agent.id })} aria-current={active ? 'page' : undefined} data-unread={dot || undefined} title={trouble}
      className={cn('row relative flex h-[92px] max-w-full min-w-[88px] flex-col items-center justify-center gap-1.5 rounded-[10px] px-2 text-inherit no-underline data-popup-open:bg-picked', HOVER, active && PICKED)}>
      <span className={cn('relative grid size-14 place-items-center', !agent.online && 'opacity-45')}>
        <WorkingRing working={working}><Face agent={agent} size={56} snug /></WorkingRing>
        {dot ? <UnreadDot size={12} className="absolute right-0.5 bottom-0.5" /> : agent.id === EGGHEAD.id && <Star />}
      </span>
      <span className={cn('block max-w-full truncate text-center text-[13px]/[18px]', agent.online && trouble ? 'text-fail' : 'text-ink')}>{agent.name}</span>
    </a>
  </HoverCard></RowMenu>
}

function AgentRow({ contact, board, active }: { contact: Contact; board: LiveAgentBoard | undefined; active: boolean }) {
  const { agent } = contact
  const { working, waiting, unread: news, line } = stateOf({ contact, board })
  const trouble = agent.online ? troubleOf(agent) : 'Offline'
  const stopped = agent.wanted === 'stopped'
  return <RowMenu agent={agent}><ConvoRow href={agentPath({ agentId: agent.id })} active={active} unread={news && !active} loud={working} title={trouble}
    mark={waiting ? <StatusMark mark="needs" /> : undefined}
    face={<span className={cn('flex', !agent.online && 'opacity-45')}><WorkingRing working={working}><Face agent={agent} size={40} snug /></WorkingRing></span>}
    name={<span className={cn('truncate', agent.online && !stopped && trouble && 'text-fail')}>{agent.name}</span>}
    line={!working && stopped ? 'Stopped' : line} /></RowMenu>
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
      {agent.canEdit && agent.id !== EGGHEAD.id && <DropdownMenuItem onClick={() => update.mutate({ featured: !agent.featured }, { onError: toastError })}><I icon={agent.featured ? PinOffIcon : PinIcon} size={16} />{agent.featured ? 'Unpin' : 'Pin'}</DropdownMenuItem>}
      {agent.canEdit && <DropdownMenuItem disabled={!agent.online} onClick={() => update.mutate({ wanted: running ? 'stopped' : 'running' }, { onError: toastError })}><I icon={running ? StopIcon : PlayIcon} size={16} />{running ? 'Stop' : 'Start'}</DropdownMenuItem>}
      {agent.canEdit && agent.canManage && <DropdownMenuItem variant="destructive" disabled={!agent.online} onClick={() => setDeleting(true)}><I icon={Delete02Icon} size={16} />Delete…</DropdownMenuItem>}
    </>}>{children}</LongPressMenu>
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} question={`Delete ${agent.name}?`} detail="Its chats, memory and skills go with it." action="Delete" onConfirm={() => remove.mutate(undefined, { onError: toastError })} />
  </>
}

export function companyName(website: string | null | undefined): string {
  if (!website) return 'OpenHut'
  const host = website.replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/:?#]/)[0]
  const label = host.split('.')[0] ?? ''
  return label ? label[0].toUpperCase() + label.slice(1) : 'OpenHut'
}

function HutMark({ website, className }: { website: string | null | undefined; className: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (!website || failed === website) return <Hut className={className} />
  return <img src={`https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&size=128&url=${encodeURIComponent(website)}`} alt="" onError={() => setFailed(website)} onLoad={(event) => { if (event.currentTarget.naturalWidth < 32) setFailed(website) }} className={cn('block shrink-0 rounded-[6px] object-contain', className)} />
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
    <DropdownMenuTrigger render={<Button type="button" variant="bare" aria-label={`You: ${name}`} title={name} className="relative grid size-9 shrink-0 place-items-center rounded-full p-0 hover:opacity-85 data-popup-open:opacity-85 phone:size-11" />}>
      <PersonFace name={name} email={email} size={32} />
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
        <DropdownMenuItem className={YOU_ROW} onClick={() => navigate('/settings')}><I icon={Settings02Icon} size={18} />Settings</DropdownMenuItem>
      </div>
      <div className="-mx-1 my-1 h-px bg-hair" />
      <div className="flex flex-col">
        <DropdownMenuItem variant="destructive" className={YOU_ROW} disabled={signOut.isPending} onClick={() => setAsking(true)}><I icon={Logout01Icon} size={18} />{`Sign out of ${here}`}</DropdownMenuItem>
      </div>
    </DropdownMenuContent> : <DropdownMenuContent side="top" align="start" className="min-w-[220px]">
      <div className="flex items-center gap-2 px-2 pt-1.5 pb-2"><span className="grid w-4 shrink-0 place-items-center"><PersonFace name={name} email={email} size={20} /></span><span className="grid min-w-0"><span className="truncate text-[14px]/[18px] text-ink">{name}</span><span className="truncate text-[12px]/[16px] text-mute">{email}</span></span></div>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => navigate('/settings/general')}><I icon={Settings02Icon} size={16} />Settings</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={signOut.isPending} onClick={out}><I icon={Logout01Icon} size={16} />Sign out</DropdownMenuItem>
    </DropdownMenuContent>}
  </DropdownMenu>
  </>
}
