import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { Cancel01Icon, ArrowDataTransferHorizontalIcon, ArrowRight01Icon, Delete02Icon, InboxIcon, KanbanIcon, Logout01Icon, Message01Icon, PinIcon, PinOffIcon, PlusSignIcon, Settings02Icon, Share08Icon, ArrowDown02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Dialog, DialogHead } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { HoverCard } from '@/components/ui/hover-card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, LongPressMenu } from '@/components/ui/dropdown-menu'
import { StatusMark } from '@/components/status-mark'
import { ConfirmDialog } from '@/components/confirm-button'
import { Hut, HutMark } from '@/components/hut'
import { Glyph } from '@/components/glyph'
import { ConvoRow, SIDEBAR_WIDTH, UnreadDot } from '@/components/sidebar-row'
import { GLASS, HOVER, I, PICKED } from '@/components/kit'
import { PersonFace } from '@/components/custom/person-face'
import { agentPath, INBOX_PATH } from '@/config/paths'
import type { SourcedThread } from '@/lib/places'
import { useDeleteAgent } from '@/features/agents/api/agents'
import { useUpdateAgent } from '@/lib/queries/agents'
import { Face, photoOf } from '@/components/agent-face'
import { troubleOf } from '@/components/agent-status'
import { useSignOut } from '@/features/auth/api'
import { hereUrl, isPhone, rememberHut, savedHuts, type Hut as SavedHut } from '@/lib/native'
import { PHONE, useMedia } from '@/lib/media'
import { placeOf } from '@/lib/huts'
import { useMe, useOwner } from '@/lib/queries/people'
import { personName } from '@/lib/format'
import { moreBelow } from '@/lib/more-below'
import { navigate, open, usePath } from '@/lib/router'
import { Feedback } from '@/components/feedback'
import { useInboxCount } from '@/features/inbox/count'
import { useShareAsTemplate } from '@/features/templates/api'
import { cn } from '@/lib/utils'
import { poseOf } from '@/lib/face'
import { useAgentsLive, type LiveAgentBoard } from '@/lib/thread-live'
import { unread } from '@/features/threads/sidebar'
import { accessOf, isPinned, replyOrder } from '@/app/layout/sidebar-order'
import { SidebarAccess, AccessDetails, accessIcons } from '@/app/layout/sidebar-access'
import { OrganizationsMenu } from '@/app/layout/organizations'

export type Contact = { agent: Agent; href: string; threads: SourcedThread[]; main?: SourcedThread; preview: string }

const RAISED = 'border-[0.5px] border-solid border-hair bg-card text-ink no-underline shadow-lift hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_4%)]'
const POPULAR = ['slack', 'github', 'linear', 'gmail'] as const
const HEAD_BUTTON = cn(RAISED, 'relative grid size-8 shrink-0 place-items-center rounded-lg p-0 phone:size-11')

type RowNote = { error: string } | { template: string }
const RowFeedback = createContext<(id: string, note?: RowNote) => void>(() => {})

function useCalmOrder(target: Contact[], box: HTMLElement | null) {
  const before = useRef(new Map<HTMLElement, number>())
  const ids = target.map(({ agent }) => agent.id).join(',')
  const [shown, setShown] = useState(ids)
  if (!shown && ids) setShown(ids)
  useEffect(() => {
    if (!box || ids === shown) return
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (box.scrollTop || box.matches(':has(:focus-visible), :active') || (matchMedia('(hover: hover)').matches && box.matches(':hover'))) return
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
          for (const row of box.querySelectorAll<HTMLElement>('.row, :scope > a[data-avatar-hover]')) before.current.set(row, row.getBoundingClientRect().top)
        }
        setShown(ids)
      }, 300)
    }
    schedule()
    const events = ['pointerleave', 'focusout', 'scroll']
    for (const event of events) box.addEventListener(event, schedule)
    return () => {
      clearTimeout(timer)
      for (const event of events) box.removeEventListener(event, schedule)
    }
  }, [box, ids, shown])
  useLayoutEffect(() => {
    for (const [row, top] of before.current) {
      const dy = top - row.getBoundingClientRect().top
      if (dy) row.animate([{ translate: `0 ${dy}px` }, { translate: 'none' }], { duration: 150, easing: 'ease-out' })
    }
    before.current.clear()
  }, [shown])
  const at = new Map(shown.split(',').map((id, i) => [id, i]))
  return [...target].sort((a, b) => (at.get(a.agent.id) ?? Infinity) - (at.get(b.agent.id) ?? Infinity))
}

export function Sidebar({ shortcuts, contacts, activeId, collapsed, onNew }: {
  shortcuts: { current: string[] }; contacts: Contact[] | undefined; activeId: string | undefined; collapsed: boolean; onNew: () => void
}) {
  const [notes, setNotes] = useState<Record<string, RowNote | undefined>>({})
  const report = (id: string, note?: RowNote) => setNotes((rows) => ({ ...rows, [id]: note }))
  const boards = useAgentsLive()
  const all = contacts ?? []
  const edges = useEdges()
  const ordered = useCalmOrder(replyOrder(all), edges.box)
  const pins = ordered.filter(isPinned)
  const loose = ordered.filter((contact) => !isPinned(contact))
  useLayoutEffect(() => { shortcuts.current = ordered.map(({ href }) => href) })
  const phone = useMedia(PHONE)
  if (collapsed) return <aside aria-label="Agents" data-moves className={cn('pushable relative flex w-14 shrink-0 flex-col items-center overflow-hidden border-r border-hair pt-[52px] pb-3 transition-[width] duration-[300ms] ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none', GLASS)}>
    <nav ref={edges.ref} aria-label="Agents" className="no-scrollbar flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto py-2">
      {ordered.map((contact) => <RailAgent key={contact.agent.id} contact={contact} board={boards.get(contact.agent.id)} active={contact.agent.id === activeId} />)}
    </nav>
    <You />
  </aside>
  return <aside data-moves className={cn('pushable relative shrink-0 overflow-hidden transition-[width] duration-[300ms] ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none', SIDEBAR_WIDTH, contacts?.length === 0 ? 'phone:hidden' : 'phone:w-full phone:border-r-0', GLASS)}>
    <div className={cn('flex h-full flex-col transition-opacity duration-300 starting:opacity-0 phone:w-full', SIDEBAR_WIDTH)}>
    <div className="flex h-[60px] shrink-0 items-start gap-2 pt-3 pr-3 pl-[52px] phone:items-center phone:pt-0 phone:pl-3">
      <span className="ml-auto flex gap-2"><InboxButton /><HeadLink href="/work" label="Work" icon={KanbanIcon} /><Tooltip label="New agent"><Button type="button" variant="bare" aria-label="New agent" className={HEAD_BUTTON} onClick={all.length ? () => open('templates') : onNew}><I icon={PlusSignIcon} size={17} /></Button></Tooltip></span>
    </div>
    <div className="max-h-[25%] overflow-y-auto">
      {all.map(({ agent }) => {
        const note = notes[agent.id]
        if (!note) return null
        return <div key={agent.id} className="flex items-start gap-1 px-4 pb-2">
          {'error' in note ? <Feedback error message={note.error} /> :
            <Feedback message={<>Shared {agent.name}. <Button type="button" variant="link" onClick={() => { report(agent.id); open(`templates:${note.template}`) }}>View template</Button></>} />}
          <Button type="button" size="icon-sm" variant="ghost" aria-label="Dismiss" onClick={() => report(agent.id)}><I icon={Cancel01Icon} size={14} /></Button>
        </div>
      })}
    </div>
    <RowFeedback value={report}>
    <div className="relative flex min-h-0 flex-1 flex-col">
      <nav ref={edges.ref} aria-label="Agents" className={cn('no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3 pointer-coarse:overscroll-y-contain pointer-coarse:select-none', edges.top && edges.bottom && 'mask-[linear-gradient(to_bottom,transparent,#000_16px,#000_calc(100%-48px),transparent)]', edges.top && !edges.bottom && 'mask-[linear-gradient(to_bottom,transparent,#000_16px)]', !edges.top && edges.bottom && 'mask-[linear-gradient(to_bottom,#000_calc(100%-48px),transparent)]')}>
        {/* A short list still needs a scroll range for native edge bounce. */}
        <div className="flex shrink-0 flex-col gap-1 pointer-coarse:min-h-[calc(100%+1px)]">
          {pins.length > 0 && <div className="flex shrink-0 flex-wrap justify-center gap-2 pt-[13px] pb-4">
            {pins.map((contact) => <Tile key={contact.agent.id} contact={contact} board={boards.get(contact.agent.id)} active={contact.agent.id === activeId} />)}
          </div>}
          {loose.map((contact) => <AgentRow key={contact.agent.id} size={phone ? 40 : 32} contact={contact} board={boards.get(contact.agent.id)} active={contact.agent.id === activeId} />)}
        </div>
      </nav>
      {edges.next && <Button type="button" variant="bare" onClick={() => edges.next?.scrollIntoView({ block: 'center', behavior: 'smooth' })}
        className="absolute bottom-2 left-1/2 flex h-[30px] -translate-x-1/2 items-center gap-1.5 rounded-full bg-unread pr-3 pl-2.5 text-[13px]/[18px] font-medium text-white shadow-[0_2px_6px_-2px_#1680f359] hover:bg-unread">
        <I icon={ArrowDown02Icon} size={14} />More unreads
      </Button>}
    </div>
    </RowFeedback>
    <footer className="flex shrink-0 flex-col gap-2 px-4 py-3 phone:pb-4">
      <div className="flex w-full items-center gap-2.5">
        <You />
        <a href="/connections" className={cn(RAISED, 'flex h-9 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium phone:h-11')}>
          <span aria-hidden className="flex shrink-0 -space-x-1">{POPULAR.map((name) => <span key={name} className="grid size-[18px] place-items-center rounded-full bg-raised ring-[1.5px] ring-(--raised)"><Glyph name={name} size={12} /></span>)}</span>
          Connect apps
        </a>
      </div>
    </footer>
    </div>
  </aside>
}

function RailAgent({ contact, board, active }: { contact: Contact; board: LiveAgentBoard | undefined; active: boolean }) {
  const { agent } = contact
  const { line, pose, unread } = stateOf({ contact, board })
  return <HoverCard offset={8} card={<RailCard face={<Face agent={agent} state={pose} size={24} snug />} name={agent.name} access={accessOf(agent)} line={line} />}>
    <a data-avatar-hover href={contact.href} aria-label={pose === 'idle' ? agent.name : agent.name + ' · ' + statusLabel(agent, pose)} aria-current={active ? 'page' : undefined}
      className={cn('relative grid size-11 shrink-0 place-items-center rounded-[10px]', HOVER, active && PICKED)}><SidebarFace agent={agent} pose={pose} size={36} />
      {unread && !active && <UnreadDot className="absolute right-0.5 bottom-0.5 ring-2 ring-sidebar" />}
    </a>
  </HoverCard>
}

function RailCard({ face, name, access, line }: { face: ReactNode; name: string; access: string; line: string }) {
  return <>
    <span className="flex min-w-0 items-center gap-2">{face}<span className="truncate text-sm text-ink">{name}</span><span className="ml-auto shrink-0 text-xs text-mute">{access}</span></span>
    {line && <p className="m-0 flex items-start gap-1.5 text-[13px]/[18px] text-body"><span className="line-clamp-2 [overflow-wrap:anywhere]">{line}</span></p>}
  </>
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
  return { box, ref, ...edges }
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

const statusMarks = { idle: null, thinking: 'working', working: 'working', waiting: 'needs', sleep: 'stopped' } as const
type SidebarPose = keyof typeof statusMarks

function statusLabel(agent: Agent, pose: SidebarPose) {
  if (pose === 'sleep') return { paused: 'Paused', stopped: 'Stopped', missing: 'Missing', running: 'Asleep' }[agent.status]
  return { idle: '', thinking: 'Thinking', working: 'Working', waiting: 'Your turn' }[pose]
}

const faceSlots = { 32: 'size-8', 36: 'size-9', 40: 'size-10', 56: 'size-14' }

function SidebarFace({ agent, size, pose }: { agent: Agent; size: keyof typeof faceSlots; pose: SidebarPose }) {
  const mark = statusMarks[pose]
  const needs = mark === 'needs'
  const photo = photoOf(agent.face)
  // Pinned faces need space for the thought bubbles outside the avatar square.
  const enlarge = size !== 56 && !photo
  return <span className={cn('relative flex items-center justify-center', faceSlots[size])}>
    <Face agent={agent} state={needs ? 'idle' : pose} size={enlarge ? Math.round(size * 1.12) : size} className="shrink-0" snug={enlarge} label={statusLabel(agent, pose) || undefined} />
    {mark === 'working' ? <i aria-hidden data-moves className={cn(
      'absolute size-3 rounded-full border-2 border-mute border-t-transparent bg-sidebar ring-2 ring-sidebar phone:bg-canvas phone:ring-canvas motion-safe:animate-[spin_2s_linear_infinite]',
      size === 56 ? 'bottom-0 left-0' : '-bottom-0.5 -left-0.5',
    )} /> : mark && <span aria-hidden className={cn('absolute -top-1 -right-1 rounded-full bg-sidebar p-0.5 phone:bg-canvas', !photo && !needs && 'motion-safe:hidden')}>
      <StatusMark mark={mark} size={13} still />
    </span>}
  </span>
}

function stateOf({ contact, board }: { contact: Contact; board: LiveAgentBoard | undefined }) {
  const waiting = board?.activity === 'waiting' || contact.threads.some((each) => each.waiting)
  const { pose, step } = poseOf({ status: contact.agent.status, board, waiting })
  const line = step || statusLabel(contact.agent, pose) || contact.preview
  return { pose, unread: waiting || (!!contact.main && unread(contact.main)), line }
}

function Tile({ contact, board, active }: { contact: Contact; board: LiveAgentBoard | undefined; active: boolean }) {
  const { agent } = contact
  const { pose, unread: news, line } = stateOf({ contact, board })
  const dot = news && !active
  const trouble = troubleOf(agent)
  return <div className={cn('row group/agent relative flex w-[calc((100%-1rem)/3)] min-w-0 items-end justify-center rounded-[10px] has-[[data-popup-open]]:bg-picked', HOVER, active && PICKED)}>
    <RowMenu agent={agent} href={contact.href}><HoverCard offset={8} card={<>
      <span className="flex min-w-0 items-center gap-2">
        <span className="relative flex shrink-0"><Face agent={agent} state={pose} size={20} />{dot && <i aria-hidden className="absolute -right-0.5 -bottom-0.5 size-2 rounded-full bg-unread shadow-[0_0_0_1.5px_var(--card)]" />}</span>
        <span className="truncate text-sm text-ink">{agent.name}</span>
      </span>
      <p className="m-0 line-clamp-2 text-sm text-body [overflow-wrap:anywhere]">{line}</p>
    </>}>
      <a data-avatar-hover href={contact.href} aria-current={active ? 'page' : undefined} data-unread={dot || undefined} title={trouble}
        className="flex min-w-0 justify-center px-2 pt-18 text-ink no-underline after:absolute after:inset-0 phone:w-full">
        <span className="absolute top-3 left-1/2 grid size-14 -translate-x-1/2 place-items-center">
          <SidebarFace agent={agent} pose={pose} size={56} />
          {dot && <UnreadDot size={12} className="absolute right-0.5 bottom-0.5" />}
        </span>
        <span className="block max-w-full truncate text-center text-[13px]/6 text-ink phone:py-1.5">{agent.name}</span>
      </a>
    </HoverCard></RowMenu>
    {agent.profile !== EGGHEAD.profile && <SidebarAccess agent={agent} tile />}
  </div>
}

function AgentRow({ contact, board, active, size }: { size: 32 | 40; contact: Contact; board: LiveAgentBoard | undefined; active: boolean }) {
  const { agent } = contact
  const { pose, unread: news } = stateOf({ contact, board })
  const trouble = troubleOf(agent)
  return <div className={cn('row group/agent flex shrink-0 items-center rounded-[10px] has-[[data-popup-open]]:bg-picked', HOVER, active && PICKED)}>
    <RowMenu agent={agent} href={contact.href}><ConvoRow data-avatar-hover href={contact.href} active={active} unread={news && !active} title={trouble}
      face={<SidebarFace agent={agent} pose={pose} size={size} />}
      name={agent.name} /></RowMenu>
    <SidebarAccess agent={agent} />
  </div>
}

function RowMenu({ agent, href, children }: { agent: Agent; href: string; children: ReactElement }) {
  const update = useUpdateAgent(agent.id)
  const remove = useDeleteAgent(agent.id)
  const share = useShareAsTemplate()
  const report = useContext(RowFeedback)
  const pin = async () => {
    report(agent.id)
    try {
      await update.mutateAsync({ featured: !agent.featured })
    } catch {
      report(agent.id, { error: `Couldn’t change the pin for ${agent.name}. Try again.` })
    }
  }
  const publish = async () => {
    report(agent.id)
    try {
      const template = await share.mutateAsync(agent)
      report(agent.id, { template: template.id })
    } catch {
      report(agent.id, { error: `Couldn’t share ${agent.name}. Check Templates and try again.` })
    }
  }
  const [deleting, setDeleting] = useState(false)
  const [access, setAccess] = useState(false)
  return <>
    <LongPressMenu cancelOnDrag menu={<>
      <DropdownMenuItem onClick={() => navigate(href)}><I icon={Message01Icon} size={16} />Open chat</DropdownMenuItem>
      {agent.profile !== EGGHEAD.profile && <DropdownMenuItem className="pointer-fine:hidden" onClick={() => setAccess(true)}><I icon={accessIcons[accessOf(agent)]} size={16} />Who has access</DropdownMenuItem>}
      {agent.canEdit && <DropdownMenuItem onClick={() => navigate(agentPath({ agentId: agent.id, dialog: 'setup' }))}><I icon={Settings02Icon} size={16} />Settings</DropdownMenuItem>}
      {agent.canEdit && <DropdownMenuItem disabled={share.isPending} onClick={publish}><I icon={Share08Icon} size={16} />Share as template</DropdownMenuItem>}
      {agent.canEdit && agent.profile !== EGGHEAD.profile && <DropdownMenuItem onClick={pin}><I icon={agent.featured ? PinOffIcon : PinIcon} size={16} />{agent.featured ? 'Unpin' : 'Pin'}</DropdownMenuItem>}
      {agent.canEdit && agent.canManage && agent.profile !== EGGHEAD.profile && <DropdownMenuItem variant="destructive" onClick={() => setDeleting(true)}><I icon={Delete02Icon} size={16} />Delete…</DropdownMenuItem>}
    </>}>{children}</LongPressMenu>
    {access && <Dialog size="confirm" onClose={() => setAccess(false)}>
      <DialogHead title={agent.name} subtitle={accessOf(agent)} onClose={() => setAccess(false)} />
      <div className="px-5 pb-4 text-sm"><AccessDetails agent={agent} /></div>
    </Dialog>}
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} question={`Delete ${agent.name}?`} detail="Its chats, memory and skills go with it." action="Delete" failure="Couldn’t delete this agent. Check the agent list and try again." onConfirm={() => remove.mutateAsync()} />
  </>
}

export function companyName(website: string | null | undefined): string {
  if (!website) return 'OpenHut'
  const host = website.replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/:?#]/)[0]
  const label = host.split('.')[0] ?? ''
  return label ? label[0].toUpperCase() + label.slice(1) : 'OpenHut'
}


const YOU_MENU = 'w-[calc(100vw-16px)] min-w-0 max-w-none rounded-[22px] border border-hair p-2 shadow-[0_6px_18px_oklch(0%_0_0/.06),0_1px_1px_oklch(0%_0_0/.05)] phone:rounded-[22px] pointer-coarse:p-2'
const YOU_ROW = 'h-11 gap-2 rounded-xl px-3 text-base [&_svg]:size-[18px] phone:rounded-xl'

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
    void rememberHut({ origin: hereUrl(), name: companyName(website), website }).then(savedHuts).then(setHuts)
  }, [me, website])
  const at = hereUrl()
  const label = (hut: { origin: string; name: string }) => huts.filter((each) => each.name === hut.name).length > 1 ? `${hut.name} (${placeOf(hut.origin)})` : hut.name
  const here = label({ origin: at, name: companyName(website) })
  const next = huts.find((hut) => hut.origin !== at)
  const out = () => signOut.mutateAsync(undefined)
  return <>
  <ConfirmDialog open={asking} onOpenChange={setAsking} question={next ? `Sign out of ${here}?` : 'Sign out?'} detail={next ? `You\u2019ll stay signed in to ${label(next)}, and it opens next.` : 'To sign in again, scan a new code from Settings\u00a0› Phone on your computer.'} action="Sign out" onConfirm={out} />
  <DropdownMenu>
    <DropdownMenuTrigger render={<Button type="button" variant="bare" aria-label={`You: ${name}`} title={name} className="relative grid size-9 shrink-0 place-items-center rounded-lg p-0 hover:opacity-85 data-popup-open:opacity-85 phone:size-11" />}>
      <PersonFace name={name} email={email} size={32} className="rounded-lg" />
    </DropdownMenuTrigger>
    {isPhone() ? <DropdownMenuContent side="top" align="start" sideOffset={8} edge={8} className={YOU_MENU}>
      <div className="flex h-11 items-center gap-2 px-3"><span className="grid w-[18px] shrink-0 place-items-center"><PersonFace name={name} email={email} size={18} /></span><span className="grid min-w-0 leading-tight"><span className="truncate text-base font-medium">{name}</span><span className="truncate text-[13px]/[17px] text-mute">{email}</span></span></div>
      <div className="-mx-1 my-1 h-px bg-hair" />
      <div className="flex flex-col">
        <div className={cn(YOU_ROW, 'flex items-center')}>
          <HutMark website={website} className="size-[18px]" />
          <span className="min-w-0 truncate">{companyName(website)}</span>
          <span className="ml-auto min-w-0 shrink truncate pl-2 text-[13px] text-mute">{placeOf(at)}</span>
        </div>
        <DropdownMenuItem className={YOU_ROW} onClick={() => navigate('/huts')}>
          <I icon={ArrowDataTransferHorizontalIcon} size={18} />Switch hut
          <span className="ml-auto flex items-center gap-1 pl-2 text-[13px] text-mute">{huts.length > 1 && `${huts.length} huts`}<I icon={ArrowRight01Icon} size={16} /></span>
        </DropdownMenuItem>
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
      <div className="flex items-center gap-2 px-2 pt-1.5 pb-2"><span className="grid w-4 shrink-0 place-items-center"><PersonFace name={name} email={email} size={20} /></span><span className="grid min-w-0"><span className="truncate text-sm text-ink">{name}</span><span className="truncate text-xs text-mute">{email}</span></span></div>
      <DropdownMenuSeparator />
      <OrganizationsMenu />
      <DropdownMenuItem onClick={() => navigate('/settings/profile')}><I icon={Settings02Icon} size={16} />Settings</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={signOut.isPending} onClick={out}><I icon={Logout01Icon} size={16} />Sign out</DropdownMenuItem>
    </DropdownMenuContent>}
  </DropdownMenu>
  </>
}
