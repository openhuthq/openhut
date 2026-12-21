import { EASE_OUT, instantMotion, reducedMotion } from '@/lib/motion'
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { Cancel01Icon, ArrowDataTransferHorizontalIcon, ArrowRight01Icon, Delete02Icon, InboxIcon, KanbanIcon, Logout01Icon, Message01Icon, PinIcon, PinOffIcon, PlusSignIcon, Settings02Icon, Share08Icon, ArrowDown02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { EGGHEAD } from '@openhut/common/bots/profiles.ts'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Dialog, DialogHead } from '@/components/ui/dialog'
import { Button, Press } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { HoverCard } from '@/components/ui/hover-card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, LongPressMenu } from '@/components/ui/dropdown-menu'
import { StatusMark } from '@/components/status-mark'
import { ConfirmDialog } from '@/components/confirm-button'
import { Hut, HutMark } from '@/components/hut'
import { Glyph } from '@/components/glyph'
import { ConvoRow, SIDEBAR_WIDTH, UnreadDot } from '@/app/layout/sidebar-row'
import { I } from '@/components/ui/icon'
import { PersonFace } from '@/components/person-face'
import { botPath, INBOX_PATH } from '@/config/paths'
import type { SourcedThread } from '@/lib/places'
import { useDeleteBot, useUpdateBot } from '@/db/bots'
import { Face, photoOf } from '@/components/bot-face'
import { troubleOf } from '@/components/bot-status'
import { hereUrl, isPhone, rememberHut, savedHuts, type Hut as SavedHut } from '@/lib/native'
import { useSwipeForward } from '@/lib/edge'
import { lastPhoneChat } from '@/app/layout/phone-page'
import { PullIndicator, usePullToRefresh } from '@/components/pull-to-refresh'
import { useScrollMemory } from '@/lib/scroll-memory'
import { PHONE, useMedia } from '@/lib/media'
import { placeOf } from '@/lib/huts'
import { useMe, useOwner } from '@/db/people'
import { personName } from '@/lib/format'
import { moreBelow } from '@/lib/more-below'
import { navigate, open, usePath } from '@/lib/router'
import { Feedback } from '@/components/feedback'
import { cn } from '@/lib/utils'
import { poseOf } from '@/lib/face'
import { useBotsLive, type LiveBotBoard } from '@/db/presence'
import { accessOf, isPinned, replyOrder } from '@/app/layout/sidebar-order'
import { SidebarAccess, AccessDetails, accessIcons } from '@/app/layout/sidebar-access'
import { OrganizationsMenu } from '@/app/layout/organizations'
import { useSignOut } from '@/features/auth'
import { useInboxCount } from '@/features/inbox'
import { useShareAsTemplate } from '@/features/templates'
import { unread } from '@/features/threads'

export type Contact = { agent: Bot; href: string; threads: SourcedThread[]; main?: SourcedThread; preview: string }

const POPULAR = ['slack', 'github', 'linear', 'gmail'] as const

type RowNote = { error: string } | { template: string }
const RowFeedback = createContext<(id: string, note?: RowNote) => void>(() => {})

// Read only the visible rows. A reply from below the fold enters at the edge.
function visibleRows(box: HTMLElement) {
  const bottom = box.getBoundingClientRect().bottom
  const tops = new Map<HTMLElement, number>()
  for (const row of box.querySelectorAll<HTMLElement>('[data-bot-row]')) {
    const top = row.getBoundingClientRect().top
    if (top >= bottom) break
    tops.set(row, top)
  }
  return { tops, bottom }
}

function useCalmOrder(target: Contact[], box: HTMLElement | null) {
  const ids = target.map(({ agent: bot }) => bot.id).join(',')
  const [shown, setShown] = useState(ids)
  if (!shown && ids) setShown(ids)
  // Measure only when committing a new order, never during normal presence updates.
  const before = useRef<ReturnType<typeof visibleRows> | null>(null)
  useLayoutEffect(() => {
    const from = before.current
    before.current = null
    if (!from || !box) return
    const to = visibleRows(box)
    for (const row of new Set([...from.tops.keys(), ...to.tops.keys()])) {
      const delta = (from.tops.get(row) ?? from.bottom) - (to.tops.get(row) ?? to.bottom)
      if (!delta) continue
      // Keep the bot moving up legible as the others slide under it.
      const front = delta > 0 ? { zIndex: 1, backgroundColor: 'var(--sidebar)' } : {}
      row.animate([{ ...front, transform: `translateY(${delta}px)` }, { ...front, transform: 'translateY(0)' }], { duration: 200, easing: EASE_OUT })
    }
  }, [shown, box])
  useEffect(() => {
    if (!box || ids === shown) return
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (box.closest('[inert]') || box.scrollTop || box.matches(':focus-within, :active') || (matchMedia('(hover: hover)').matches && box.matches(':hover'))) return
        if (!reducedMotion()) before.current = visibleRows(box)
        setShown(ids)
      }, 300)
    }
    schedule()
    const covered = new MutationObserver(schedule)
    const sidebar = box.closest('aside')
    if (sidebar) covered.observe(sidebar, { attributes: true, attributeFilter: ['inert'] })
    const events = ['pointerleave', 'pointerup', 'pointercancel', 'focusout', 'scroll']
    for (const event of events) box.addEventListener(event, schedule)
    return () => {
      clearTimeout(timer)
      covered.disconnect()
      for (const event of events) box.removeEventListener(event, schedule)
    }
  }, [box, ids, shown])
  const at = new Map(shown.split(',').map((id, i) => [id, i]))
  return [...target].sort((a, b) => (at.get(a.agent.id) ?? Infinity) - (at.get(b.agent.id) ?? Infinity))
}

export function Sidebar({ shortcuts, contacts, activeId, collapsed, onNew, retry, onRefresh }: {
  retry?: () => void
  onRefresh?: () => Promise<unknown> | void
  shortcuts: { current: string[] }; contacts: Contact[] | undefined; activeId: string | undefined; collapsed: boolean; onNew: () => void
}) {
  const [notes, setNotes] = useState<Record<string, RowNote | undefined>>({})
  const report = (id: string, note?: RowNote) => setNotes((rows) => ({ ...rows, [id]: note }))
  const boards = useBotsLive()
  const all = contacts ?? []
  const edges = useEdges()
  const ordered = useCalmOrder(replyOrder(all), edges.box)
  const pins = ordered.filter(isPinned)
  const loose = ordered.filter((contact) => !isPinned(contact))
  useLayoutEffect(() => { shortcuts.current = ordered.map(({ href }) => href) })
  const phone = useMedia(PHONE)
  const aside = useRef<HTMLElement>(null)
  const pull = usePullToRefresh({ container: edges.box, onRefresh: () => onRefresh?.() })
  useScrollMemory({ key: 'sidebar', element: edges.box })
  useSwipeForward({ element: aside, enabled: phone && !activeId, onForward: () => {
    const target = lastPhoneChat() ?? ordered[0]?.href
    if (target) navigate(target)
  } })
  if (collapsed) return <aside aria-label="Bots" className="relative flex w-20 shrink-0 flex-col items-center overflow-hidden bg-sidebar pt-14 pb-4">
    <nav ref={edges.ref} aria-label="Bots" className="no-scrollbar flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-x-hidden overflow-y-auto p-4 pt-2">
      {retry && <Button variant="link" onClick={retry}>Retry</Button>}
      {ordered.map((contact) => <RailBot key={contact.agent.id} contact={contact} board={boards.get(contact.agent.id)} active={contact.agent.id === activeId} />)}
    </nav>
    <You />
  </aside>
  return <aside ref={aside} className={cn('relative shrink-0 overflow-hidden phone:min-h-0 phone:flex-1', SIDEBAR_WIDTH, contacts?.length === 0 ? 'phone:hidden' : 'phone:w-full phone:border-r-0', 'bg-sidebar phone:bg-canvas')}>
    <div className={cn('flex h-full flex-col phone:w-full', SIDEBAR_WIDTH)}>
    <div className="flex h-[60px] shrink-0 items-start gap-2 pt-4 pr-4 pl-14 phone:h-13 phone:items-center phone:px-4 phone:pt-0">
      <h1 className="m-0 hidden text-[20px]/[26px] font-semibold tracking-[-.02em] text-ink phone:block">Bots</h1>
      <span className="ml-auto flex gap-2">
        <span className="contents phone:hidden"><InboxButton /><HeadLink href="/work" label="Work" icon={KanbanIcon} /></span>
        <Tooltip label="New bot"><Button variant="float" size="icon" aria-label="New bot" onClick={all.length ? () => open('templates') : onNew}><I icon={PlusSignIcon} size={17} /></Button></Tooltip>
      </span>
    </div>
    <div className="max-h-[25%] overflow-y-auto">
      {all.map(({ agent: bot }) => {
        const note = notes[bot.id]
        if (!note) return null
        return <div key={bot.id} className="flex items-start gap-1 px-4 pb-2">
          {'error' in note ? <Feedback error message={note.error} /> :
            <Feedback message={<>Shared {bot.name}. <Button variant="link" onClick={() => { report(bot.id); open(`templates:${note.template}`) }}>View template</Button></>} />}
          <Button size="icon-sm" variant="ghost" aria-label="Dismiss" onClick={() => report(bot.id)}><I icon={Cancel01Icon} size={14} /></Button>
        </div>
      })}
    </div>
    <RowFeedback value={report}>
    <div className="relative flex min-h-0 flex-1 flex-col">
      <nav ref={edges.ref} data-scroll-root aria-label="Bots" className={cn('no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-3 phone:px-3 pointer-coarse:overscroll-y-contain pointer-coarse:select-none', edges.top && edges.bottom && 'mask-[linear-gradient(to_bottom,transparent,#000_16px,#000_calc(100%-48px),transparent)]', edges.top && !edges.bottom && 'mask-[linear-gradient(to_bottom,transparent,#000_16px)]', !edges.top && edges.bottom && 'mask-[linear-gradient(to_bottom,#000_calc(100%-48px),transparent)]')}>
        <PullIndicator {...pull} />
        {/* A short list still needs a scroll range for native edge bounce. */}
        <div className="flex shrink-0 flex-col gap-1 pointer-coarse:min-h-[calc(100%+1px)]">
          {retry && <div role="alert" className="px-3 py-2 text-sm">Couldn’t load the list. <Button variant="link" onClick={retry}>Try again</Button></div>}
          {!contacts && !retry && <div role="status" aria-label="Loading bots" className="flex flex-col gap-1">
            <div className="flex justify-center pt-[13px] pb-4"><span className="size-14 rounded-full bg-soft" /></div>
            {[0, 1, 2].map((row) => <div key={row} className="flex min-h-[50px] items-center gap-3 px-3 py-2 phone:min-h-[68px] phone:gap-3.5 phone:py-3">
              <span className="size-8 rounded-full bg-soft phone:size-10" /><span className="h-3 w-1/2 rounded-md bg-soft" />
            </div>)}
          </div>}
          {pins.length > 0 && <div className="flex shrink-0 flex-wrap justify-center gap-2 pt-[13px] pb-4">
            {pins.map((contact) => <Tile key={contact.agent.id} contact={contact} board={boards.get(contact.agent.id)} active={contact.agent.id === activeId} />)}
          </div>}
          {loose.map((contact) => <BotRow key={contact.agent.id} size={phone ? 40 : 32} contact={contact} board={boards.get(contact.agent.id)} active={contact.agent.id === activeId} />)}
        </div>
      </nav>
      {edges.next && <Press onClick={() => edges.next?.scrollIntoView({ block: 'center', behavior: instantMotion() ? 'instant' : 'smooth' })}
        className="absolute bottom-2 left-1/2 flex h-[30px] phone:h-11 -translate-x-1/2 items-center gap-1.5 rounded-full bg-unread pr-3 pl-2.5 text-caption font-medium text-white shadow-[0_2px_6px_-2px_#1680f359] hover:bg-unread">
        <I icon={ArrowDown02Icon} size={14} />More unreads
      </Press>}
    </div>
    </RowFeedback>
    <footer className="flex shrink-0 flex-col gap-2 p-4 phone:pt-3">
      <div className="flex w-full items-center gap-2.5">
        <You />
        <Button variant="float" href="/connections" className="@container min-w-0 flex-1">
          <span aria-hidden className="hidden shrink-0 -space-x-1 @[10rem]:flex">{POPULAR.map((name) => <span key={name} className="grid size-[18px] place-items-center rounded-full bg-raised ring-[1.5px] ring-(--raised)"><Glyph name={name} size={12} /></span>)}</span>
          Connect apps
        </Button>
      </div>
    </footer>
    </div>
  </aside>
}

function RailBot({ contact, board, active }: { contact: Contact; board: LiveBotBoard | undefined; active: boolean }) {
  const { agent: bot } = contact
  const { line, pose, unread } = stateOf({ contact, board })
  return <HoverCard offset={8} card={<RailCard face={<Face bot={bot} state={pose} size={24} snug still />} name={bot.name} access={accessOf(bot)} line={line} />}>
    <a data-bot-row data-avatar-hover href={contact.href} aria-label={pose === 'idle' ? bot.name : bot.name + ' · ' + statusLabel(bot, pose)} aria-current={active ? 'page' : undefined}
      className={cn('relative grid size-12 shrink-0 place-items-center rounded-xl hover:bg-hover focus-visible:ring-2 focus-visible:ring-unread', active && 'bg-picked hover:bg-picked')}><SidebarFace bot={bot} pose={pose} size={32} />
      {unread && !active && <UnreadDot className="absolute right-1 bottom-1 ring-2 ring-sidebar" />}
    </a>
  </HoverCard>
}

function RailCard({ face, name, access, line }: { face: ReactNode; name: string; access: string; line: string }) {
  return <>
    <span className="flex min-w-0 items-center gap-2">{face}<span className="truncate text-sm text-ink">{name}</span><span className="ml-auto shrink-0 text-xs text-mute">{access}</span></span>
    {line && <p className="m-0 flex items-start gap-1.5 text-caption text-body"><span className="line-clamp-2 [overflow-wrap:anywhere]">{line}</span></p>}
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
      const top = box.scrollTop > 1
      const below = moreBelow(box)
      setEdges((previous) => previous.top === top && previous.bottom === below && previous.next === next ? previous : { top, bottom: below, next })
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
  return <Tooltip label={label}><Button variant="float" size="icon" href={href} aria-label={label} aria-current={active ? 'page' : undefined} className={active ? 'bg-picked' : undefined}>
    <I icon={icon} size={17} />
    {dot && <i aria-hidden className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-fail shadow-[0_0_0_1.5px_var(--sidebar)]" />}
  </Button></Tooltip>
}

const statusMarks = { idle: null, thinking: 'working', working: 'working', waiting: 'needs', sleep: 'stopped' } as const
type SidebarPose = keyof typeof statusMarks

function statusLabel(bot: Bot, pose: SidebarPose) {
  if (pose === 'sleep') return { paused: 'Paused', stopped: 'Stopped', missing: 'Missing', running: 'Asleep' }[bot.status]
  return { idle: '', thinking: 'Thinking', working: 'Working', waiting: 'Your turn' }[pose]
}

const faceSlots = { 32: 'size-8', 40: 'size-10', 56: 'size-14' }

function SidebarFace({ bot, size, pose }: { bot: Bot; size: keyof typeof faceSlots; pose: SidebarPose }) {
  const mark = statusMarks[pose]
  const needs = mark === 'needs'
  const photo = photoOf(bot.face)
  const enlarge = size === 40 && !photo
  return <span className={cn('relative flex items-center justify-center', faceSlots[size])}>
    <Face bot={bot} state={needs ? 'idle' : pose} still size={enlarge ? Math.round(size * 1.12) : size} className="shrink-0" snug={enlarge} label={statusLabel(bot, pose) || undefined} />
    {mark === 'working' ? <i aria-hidden className={cn(
      'absolute size-2.5 rounded-full bg-pass ring-2 ring-sidebar phone:size-3 phone:border-2 phone:border-mute phone:border-t-transparent phone:bg-canvas phone:ring-canvas phone:motion-safe:animate-spin-slow',
      size === 56 ? 'bottom-0 left-0' : '-bottom-0.5 -left-0.5',
    )} /> : mark && <span aria-hidden className={cn('absolute -top-1 -right-1 rounded-full bg-sidebar p-0.5 phone:bg-canvas', !photo && !needs && 'motion-safe:hidden')}>
      <StatusMark mark={mark} size={13} />
    </span>}
  </span>
}

function stateOf({ contact, board }: { contact: Contact; board: LiveBotBoard | undefined }) {
  const waiting = board?.activity === 'waiting' || contact.threads.some((each) => each.waiting)
  const { pose, step } = poseOf({ status: contact.agent.status, board, waiting })
  const line = step || statusLabel(contact.agent, pose) || contact.preview
  return { pose, unread: waiting || (!!contact.main && unread(contact.main)), line }
}

function Tile({ contact, board, active }: { contact: Contact; board: LiveBotBoard | undefined; active: boolean }) {
  const { agent: bot } = contact
  const { pose, unread: news, line } = stateOf({ contact, board })
  const dot = news && !active
  const trouble = troubleOf(bot)
  return <div className={cn('row group/bot relative flex w-[calc((100%-1rem)/3)] min-w-0 items-end justify-center rounded-[10px] has-[[data-popup-open]]:bg-picked hover:bg-hover', active && 'bg-picked hover:bg-picked')}>
    <RowMenu bot={bot} href={contact.href}><HoverCard offset={8} card={<>
      <span className="flex min-w-0 items-center gap-2">
        <span className="relative flex shrink-0"><Face bot={bot} state={pose} size={20} still />{dot && <i aria-hidden className="absolute -right-0.5 -bottom-0.5 size-2 rounded-full bg-unread shadow-[0_0_0_1.5px_var(--card)]" />}</span>
        <span className="truncate text-sm text-ink">{bot.name}</span>
      </span>
      <p className="m-0 line-clamp-2 text-sm text-body [overflow-wrap:anywhere]">{line}</p>
    </>}>
      <a data-avatar-hover href={contact.href} aria-current={active ? 'page' : undefined} data-unread={dot || undefined} title={trouble}
        className="flex min-w-0 justify-center px-2 pt-18 text-ink no-underline after:absolute after:inset-0 phone:w-full">
        <span className="absolute top-3 left-1/2 grid size-14 -translate-x-1/2 place-items-center">
          <SidebarFace bot={bot} pose={pose} size={56} />
          {dot && <UnreadDot size={12} className="absolute right-0.5 bottom-0.5" />}
        </span>
        <span className="block max-w-full truncate text-center text-caption/6 text-ink phone:py-1.5">{bot.name}</span>
      </a>
    </HoverCard></RowMenu>
    {bot.profile !== EGGHEAD.profile && <SidebarAccess bot={bot} tile />}
  </div>
}

function BotRow({ contact, board, active, size }: { size: 32 | 40; contact: Contact; board: LiveBotBoard | undefined; active: boolean }) {
  const { agent: bot } = contact
  const { pose, unread: news } = stateOf({ contact, board })
  const trouble = troubleOf(bot)
  return <div data-bot-row className={cn('row group/bot flex shrink-0 items-center rounded-lg has-[[data-popup-open]]:bg-picked hover:bg-hover', active && 'bg-picked hover:bg-picked')}>
    <RowMenu bot={bot} href={contact.href}><ConvoRow data-avatar-hover href={contact.href} active={active} unread={news && !active} title={trouble || bot.name}
      face={<SidebarFace bot={bot} pose={pose} size={size} />}
      name={bot.name} /></RowMenu>
    <SidebarAccess bot={bot} />
  </div>
}

function RowMenu({ bot, href, children }: { bot: Bot; href: string; children: ReactElement }) {
  const update = useUpdateBot(bot.id)
  const remove = useDeleteBot(bot.id)
  const share = useShareAsTemplate()
  const report = useContext(RowFeedback)
  const pin = async () => {
    report(bot.id)
    try {
      await update.mutateAsync({ featured: !bot.featured })
    } catch {
      report(bot.id, { error: `Couldn’t change the pin for ${bot.name}. Try again.` })
    }
  }
  const publish = async () => {
    report(bot.id)
    try {
      const template = await share.mutateAsync(bot)
      report(bot.id, { template: template.id })
    } catch {
      report(bot.id, { error: `Couldn’t share ${bot.name}. Check Templates and try again.` })
    }
  }
  const [deleting, setDeleting] = useState(false)
  const [access, setAccess] = useState(false)
  return <>
    <LongPressMenu cancelOnDrag menu={<>
      <DropdownMenuItem onClick={() => navigate(href)}><I icon={Message01Icon} size={16} />Open chat</DropdownMenuItem>
      {bot.profile !== EGGHEAD.profile && <DropdownMenuItem className="pointer-fine:hidden" onClick={() => setAccess(true)}><I icon={accessIcons[accessOf(bot)]} size={16} />Who has access</DropdownMenuItem>}
      {bot.canEdit && <DropdownMenuItem onClick={() => navigate(botPath({ botId: bot.id, dialog: 'setup' }))}><I icon={Settings02Icon} size={16} />Settings</DropdownMenuItem>}
      {bot.canEdit && <DropdownMenuItem disabled={share.isPending} onClick={publish}><I icon={Share08Icon} size={16} />Share as template</DropdownMenuItem>}
      {bot.canEdit && bot.profile !== EGGHEAD.profile && <DropdownMenuItem onClick={pin}><I icon={bot.featured ? PinOffIcon : PinIcon} size={16} />{bot.featured ? 'Unpin' : 'Pin'}</DropdownMenuItem>}
      {bot.canEdit && bot.canManage && bot.profile !== EGGHEAD.profile && <DropdownMenuItem variant="destructive" onClick={() => setDeleting(true)}><I icon={Delete02Icon} size={16} />Delete…</DropdownMenuItem>}
    </>}>{children}</LongPressMenu>
    {access && <Dialog size="confirm" onClose={() => setAccess(false)}>
      <DialogHead title={bot.name} subtitle={accessOf(bot)} onClose={() => setAccess(false)} />
      <div className="px-5 pb-4 text-sm"><AccessDetails bot={bot} /></div>
    </Dialog>}
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} question={`Delete ${bot.name}?`} detail="Its chats, memory and skills go with it." action="Delete" failure="Couldn’t delete this bot. Check the bot list and try again." onConfirm={() => remove.mutateAsync()} />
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
    <DropdownMenuTrigger render={<Press aria-label={`You: ${name}`} title={name} className="relative grid size-9 shrink-0 place-items-center rounded-lg p-0 hover:opacity-85 data-popup-open:opacity-85 phone:size-11" />}>
      <PersonFace name={name} email={email} size={32} className="rounded-lg" />
    </DropdownMenuTrigger>
    {isPhone() ? <DropdownMenuContent side="top" align="start" sideOffset={8} edge={8} className={YOU_MENU}>
      <div className="flex h-11 items-center gap-2 px-3"><span className="grid w-[18px] shrink-0 place-items-center"><PersonFace name={name} email={email} size={18} /></span><span className="grid min-w-0 leading-tight"><span className="truncate text-base font-medium">{name}</span><span className="truncate text-caption/[17px] text-mute">{email}</span></span></div>
      <div className="-mx-1 my-1 h-px bg-hair" />
      <div className="flex flex-col">
        <div className={cn(YOU_ROW, 'flex items-center')}>
          <HutMark website={website} className="size-[18px]" />
          <span className="min-w-0 truncate">{companyName(website)}</span>
          <span className="ml-auto min-w-0 shrink truncate pl-2 text-caption text-mute">{placeOf(at)}</span>
        </div>
        <DropdownMenuItem className={YOU_ROW} onClick={() => navigate('/huts')}>
          <I icon={ArrowDataTransferHorizontalIcon} size={18} />Switch hut
          <span className="ml-auto flex items-center gap-1 pl-2 text-caption text-mute">{huts.length > 1 && `${huts.length} huts`}<I icon={ArrowRight01Icon} size={16} /></span>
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
