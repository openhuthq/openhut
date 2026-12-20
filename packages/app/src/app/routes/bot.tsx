import { authoritative } from '@/lib/grant-list'
import { overlayOpen } from '@/lib/edge'
import { PhonePage } from '@/app/layout/phone-page'
import { focusNextComposer, usePhoneBack } from '@/lib/layout'
import { SceneLoading } from '@/components/empty-art'
import { PhoneHeader } from '@/components/push-list'
import { stepOf } from '@/lib/models'
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { ComputerIcon, File01Icon, GridTableIcon, Message01Icon, PencilEdit02Icon, Settings02Icon } from '@hugeicons/core-free-icons'
import { HOVER, I, ICON_BUTTON, PaneHead } from '@/components/kit'
import { Tooltip } from '@/components/ui/tooltip'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { COMPUTER_PANE, ComputerDot, ComputerPane, HeadIcon, NeedsBadge, ThreadsCard, useBotThreads } from '@/app/routes/bot-panel'
import { ErrorNote } from '@/components/error-note'
import { ErrorBoundary, lazyView } from '@/components/error-boundary'
import { ComputerView, ComputerWatch, ScreenDot, type ScreenState } from '@/features/computer/computer'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { BOT_DIALOGS, botPath, artifactPath, goneBotPath, THREAD_PREFIX, threadRoute, type BotDialog } from '@/config/paths'
import { hasParentEntry } from '@/app/routes'
import { ArtifactDock, NotesMarkdown, SplitTabs, type PaneProps, type SplitTab } from '@/features/artifacts/artifact-pane'
import { FILE_PREFIX, FilePane } from '@/features/threads/components/file-pane'
import { TABLE_PREFIX, TablePane } from '@/features/threads/components/table-pane'
import { CoderMark } from '@/components/coder-mark'
import { useLast, usePresence } from '@/lib/motion'
import { ArtifactCardLink, ArtifactName } from '@/features/artifacts/artifact-card'
import { useBot, useBots } from '@/lib/queries/bots'
import { ChannelDialog } from '@/features/bots/channels/channels'
import { DoesDialog, SyncFace } from '@/features/bots/components/panel'
import { Chat, NewChat, ThreadPane } from '@/features/threads/components/chat'
import { useTracked } from '@/features/threads/components/tracked-threads'
import { threadQuery } from '@/features/threads/api/threads'
import { tabMark } from '@/features/threads/rows'
import { shownTitle } from '@/features/threads/sidebar'
import { Face } from '@/components/bot-face'
import { ChatMarkdown, ChatParts } from '@/features/threads/components/messages'
import { ASKS } from '@/app/ask-slots'
import { RequestError } from '@/lib/api-client'
import { BOTS_KEY } from '@/lib/query-keys'
import { PHONE, useMedia } from '@/lib/media'
import { navigate, open, Redirect, useOpen, useSearch } from '@/lib/router'
import { fromOtherPage } from '@/app/layout/phone-page'
import { ForBot } from '@/features/connections/for-bot'

const CustomizeDialog = lazyView(() => import('@/features/bots/components/customize').then((module) => module.CustomizeDialog))
const NewBotDialog = lazyView(() => import('@/features/bots/components/new-bot').then((module) => module.NewBotDialog))
const NewBotSteps = lazyView(() => import('@/features/models/models-settings').then((module) => module.NewBotSteps))
const RoutinesDialog = lazyView(() => import('@/features/routines/routines-dialog').then((module) => module.RoutinesDialog))
const ToolPermissionsDialog = lazyView(() => import('@/features/connections/components/tool-permissions').then((module) => module.ToolPermissionsDialog))
const WebhooksDialog = lazyView(() => import('@/features/webhooks/webhooks-dialog').then((module) => module.WebhooksDialog))
const SetupDialog = lazyView(() => import('@/features/bots/components/setup-dialog').then((module) => module.SetupDialog))
const AddAppDialog = lazyView(() => import('@/features/connections/components/add-app').then((module) => module.AddAppDialog))

const LAST_THREAD = new Map<string, string>()
const LAST_ARTIFACT = new Map<string, string>()

export function BotView({ botId, threadId: routeThread, artifactId: routeArtifact, dialog, detail }: { botId: string; threadId?: string; artifactId?: string; dialog: BotDialog | undefined; detail: string | undefined }) {
  if (!dialog && routeThread) LAST_THREAD.set(botId, routeThread)
  if (!dialog && !routeThread) LAST_THREAD.delete(botId)
  if (!dialog && routeArtifact) LAST_ARTIFACT.set(botId, routeArtifact)
  if (!dialog && !routeArtifact) LAST_ARTIFACT.delete(botId)
  const threadId = routeThread ?? (dialog ? LAST_THREAD.get(botId) : undefined)
  // A dialog's URL has no artifact, so the open one is remembered and the right pane stays put.
  const artifactId = routeArtifact ?? (dialog ? LAST_ARTIFACT.get(botId) : undefined)
  const fetched = useBot(botId)
  const last = useLast(fetched.data)
  // A list placeholder or a previous bot cannot grant access to private data.
  const bot = { ...fetched, data: last?.id !== botId ? undefined
    : !authoritative(fetched) ? { ...last, canEdit: false, canManage: false } : last }
  const bots = useBots()
  const client = useQueryClient()
  const gone = bot.error instanceof RequestError && bot.error.status === 404
  useEffect(() => { if (gone) void client.invalidateQueries({ queryKey: BOTS_KEY, exact: true }) }, [gone, client])
  const away = gone && bots.data && !bots.isFetching ? goneBotPath({ botId, listed: bots.data.map((each) => each.id) }) : undefined
  const { refetch } = bot
  const moved = gone && !!bots.data && !bots.isFetching && !away
  useEffect(() => { if (moved) void refetch() }, [moved, bots.dataUpdatedAt, refetch])
  const phone = useMedia(PHONE)
  const narrow = useMedia('(max-width: 900px)')
  const back = usePhoneBack()
  const search = useSearch()
  const starting = !routeThread && new URLSearchParams(search).has('new')
  const overlay = useOpen()
  const [opened = '', linkedDetail] = (overlay ?? '').split(':')
  const linked = BOT_DIALOGS.find((each) => each === opened)
  const [row, setRow] = useState<HTMLDivElement | null>(null)
  const [sheet, setSheet] = useState(false)
  const [enlarged, setEnlarged] = useState(false)
  useEffect(() => setEnlarged(false), [artifactId])
  const leave = () => {
    const parent = threadRoute({ botId, threadId: threadId ?? botId })
    if (hasParentEntry(history.state?.from, parent)) history.back()
    else navigate(parent, true)
  }
  const artifactPane = usePresence(!!artifactId)
  const shownArtifact = useLast(artifactId)
  const [browsing, setBrowsing] = useState(false)
  const [screenState, setScreenState] = useState<ScreenState>('load')
  const viewing = !!artifactId
  const [threadsPref, setThreadsPref] = useStoredFlag({ key: 'openhut.threadsOpen', fallback: false })
  const [threadsInSplit, setThreadsInSplit] = useState(false)
  useEffect(() => { if (viewing) setThreadsInSplit(false) }, [viewing])
  const threadsOpen = viewing ? threadsInSplit : threadsPref
  const toggleThreads = () => viewing ? setThreadsInSplit(!threadsInSplit) : setThreadsPref(!threadsPref)
  const threadsButton = useRef<HTMLButtonElement>(null)
  const closeThreads = () => {
    toggleThreads()
    threadsButton.current?.focus({ preventScroll: true })
  }
  const opener = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (phone || !row) return
    if (viewing) {
      const active = document.activeElement
      opener.current = active instanceof HTMLElement && row.contains(active) ? active : null
    } else if (artifactPane.closing) {
      const target = opener.current?.isConnected ? opener.current : row.querySelector('textarea')
      target?.focus({ preventScroll: true })
      opener.current = null
    }
  }, [phone, row, viewing, artifactPane.closing])
  const [tabs, setTabs] = useState<string[]>([])
  const activeTab = useRef<HTMLButtonElement>(null)
  // Switching pane types remounts the tab strip, including the focused button.
  const focusTab = () => requestAnimationFrame(() => {
    if (document.activeElement === document.body) activeTab.current?.focus({ preventScroll: true })
  })
  const closeSplit = () => { setTabs([]); leave() }
  // An empty area of the preview can leave focus on the document body.
  const escape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || event.isComposing) return
    if (event.target !== document.body && !(event.target instanceof Node && row?.contains(event.target))) return
    if (overlayOpen()) return
    if (enlarged) { setEnlarged(false); focusTab() }
    else if (threadsOpen) closeThreads()
    else if (viewing) closeSplit()
    else return
    event.preventDefault()
  })
  useEffect(() => {
    if (phone || !row || (!viewing && !threadsOpen)) return
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [phone, row, viewing, threadsOpen])
  useEffect(() => setTabs([]), [botId])
  useEffect(() => { if (artifactId) setTabs((list) => list.includes(artifactId) ? list : [...list, artifactId]) }, [artifactId])
  const openTabs = artifactId && !tabs.includes(artifactId) ? [...tabs, artifactId] : tabs
  const computerTab = artifactId === COMPUTER_PANE
  const threads = useBotThreads(botId)
  const delegated = useTracked({ parentId: threadId ?? botId, enabled: true })
  const threadTabs = openTabs.filter((id) => id.startsWith(THREAD_PREFIX)).map((id) => id.slice(THREAD_PREFIX.length).split('/'))
  const tabThreads = useQueries({ queries: threadTabs.map(([leadId, id]) => threadQuery({ botId: leadId, threadId: id })) })
  const parts = useMemo(() => ({ Artifact: ArtifactCardLink, ArtifactName }), [])
  if (away) return <Redirect to={away} />
  if (!bot.data) return <div className="flex min-w-0 flex-1 phone:flex-col">
    {phone && <PhoneHeader back label="Bot" title="Bot" onClose={back} />}
    <section className="grid flex-1 place-items-center bg-canvas">{bot.isPending && <SceneLoading />}{!gone && <ErrorNote message={bot.error?.message} />}</section>
  </div>
  const dialogs = dialog || !linked ? <Dialogs bot={bot.data} dialog={dialog} detail={detail} /> : <Dialogs bot={bot.data} dialog={linked} detail={linkedDetail} onClose={() => open()} />
  const hasBrowser = bot.data.browser && bot.data.canEdit
  const pick = (id: string) => navigate(artifactPath({ botId, threadId: threadId ?? botId, artifactId: id }), !!artifactId)
  const closeTab = (id: string) => {
    const left = openTabs.filter((each) => each !== id)
    setTabs(left)
    if (id !== artifactId) return
    const next = left[Math.min(openTabs.indexOf(id), left.length - 1)]
    if (next) pick(next)
    else leave()
  }
  const computerOpen = viewing && openTabs.includes(COMPUTER_PANE)
  const toggleComputer = () => computerOpen ? closeTab(COMPUTER_PANE) : pick(COMPUTER_PANE)
  const data = bot.data
  const watched = data.browser && data.canEdit
  const modal = !!dialog || !!overlay
  const coveredByPreview = viewing && (phone || narrow || sheet || enlarged)
  const paneOf = (id: string) => {
    if (id === COMPUTER_PANE) return (props: PaneProps) => watched
      ? <ComputerView bot={data} control={!!hasBrowser} sheet={props.sheet} onState={setScreenState} onBrowsing={setBrowsing}>{({ screen, headerActions, actions, full }) => <ComputerPane preview={screen} headerActions={headerActions} actions={actions} sheet={props.sheet} bare={full} enlarged={props.enlarged} tabs={props.tabs} onEnlarge={props.onEnlarge} onClose={props.onClose} />}</ComputerView>
      : <ComputerPane sheet={props.sheet} enlarged={props.enlarged} tabs={props.tabs} onEnlarge={props.onEnlarge} onClose={props.onClose} />
    if (id.startsWith(FILE_PREFIX)) return (props: PaneProps) => <FilePane key={id} botId={botId} botName={data.name} asleep={data.asleep} threadId={threadId ?? botId} path={id.slice(FILE_PREFIX.length)} {...props} />
    if (id.startsWith(TABLE_PREFIX)) return (props: PaneProps) => <TablePane key={id} id={id.slice(TABLE_PREFIX.length)} {...props} />
    if (id.startsWith(THREAD_PREFIX)) {
      const [leadId, tracked] = id.slice(THREAD_PREFIX.length).split('/')
      const lead = bots.data?.find((each) => each.id === leadId)
      if (!lead) return (props: PaneProps) => <div className="flex min-w-0 flex-1 flex-col">
        {phone ? <PhoneHeader title="Thread" label="Thread" onClose={props.onClose} /> : <PaneHead {...props} title="Thread" />}
        {!bots.isPending && <p className="px-4">This thread is unavailable.</p>}
      </div>
      return (props: PaneProps) => <ThreadPane covered={modal || artifactPane.closing} key={id} bot={lead} threadId={tracked} asks={ASKS} {...props} />
    }
    return undefined
  }
  const tabOf = (id: string): SplitTab => {
    if (id === COMPUTER_PANE) return { id, icon: <I icon={ComputerIcon} size={14} />, label: `${data.name}’s computer`, badge: watched && <ScreenDot state={screenState} /> }
    if (id.startsWith(FILE_PREFIX)) return { id, icon: <I icon={File01Icon} size={14} />, label: id.slice(FILE_PREFIX.length).split('/').at(-1) }
    if (id.startsWith(TABLE_PREFIX)) return { id, icon: <I icon={GridTableIcon} size={14} />, label: 'Table' }
    if (id.startsWith(THREAD_PREFIX)) {
      const [leadId, tracked] = id.slice(THREAD_PREFIX.length).split('/')
      const run = delegated?.find((each) => each.id === tracked)
      const thread = tabThreads[threadTabs.findIndex((each) => each[1] === tracked)]?.data
      const lead = bots.data?.find((each) => each.id === leadId)
      const mark = tabMark({ said: thread?.messages, ran: run?.to, lead: leadId, viewer: botId })
      const icon = { thread: <I icon={Message01Icon} size={14} />, face: lead && <Face bot={lead} size={14} snug label={lead.name} />, claude: <CoderMark coder="claude" size={14} />, codex: <CoderMark coder="codex" size={14} />, gemini: <CoderMark coder="gemini" size={14} /> }[mark]
      return { id, icon, label: run?.title ?? (thread ? shownTitle(thread.title) : 'Thread') }
    }
    return { id }
  }
  const tabBar = shownArtifact && <SplitTabs tabs={openTabs.map(tabOf)} active={shownArtifact} activeTab={activeTab}
    onPick={(id) => { pick(id); focusTab() }}
    onClose={(id) => { closeTab(id); if (openTabs.length > 1) focusTab() }} />
  const head = { open: threadsOpen, onToggle: toggleThreads }
  const settings = <Tooltip label="Settings"><a href={botPath({ botId, dialog: 'setup', detail: 'general' })} aria-label={`Settings for ${bot.data.name}`} className={cn(ICON_BUTTON, 'grid size-9 place-items-center rounded-full text-mute hover:text-ink', HOVER)}><I icon={Settings02Icon} size={17} /></a></Tooltip>
  const chat = (id: string, covered = false) => <ErrorBoundary key={id}><Chat covered={covered || modal || coveredByPreview} bot={data} threadId={id} asks={ASKS} actions={actions}
    onTitle={phone ? () => navigate(botPath({ botId, dialog: 'setup' })) : undefined} panel={phone ? undefined : head} /></ErrorBoundary>
  const actions = <>
    {!starting && <HeadIcon icon={PencilEdit02Icon} label="New chat" active={false} onClick={() => {
      focusNextComposer()
      navigate(`${botPath({ botId })}?new`)
    }} />}
    <HeadIcon ref={threadsButton} icon={Message01Icon} label="Threads" active={!phone && threadsOpen} onClick={phone ? () => open(`threads:${botId}`) : toggleThreads} badge={<NeedsBadge count={threads.needs} />} />
    <HeadIcon icon={ComputerIcon} label="Computer" active={!phone && computerOpen} onClick={toggleComputer} badge={<ComputerDot bot={bot.data} browsing={browsing} />} />
    {!phone && settings}
  </>
  return <>
    <SyncFace bot={bot.data} />
    <NotesMarkdown value={ChatMarkdown}><ChatParts value={parts}><div ref={setRow} data-threads={!phone && threadsOpen && !viewing ? '' : undefined} className="relative flex min-w-0 flex-1">
    <div hidden={!!artifactId && enlarged} className="group/chat relative flex min-w-0 flex-1">
      {starting ? <NewChat covered={modal || coveredByPreview} key={botId} bot={bot.data} tools={actions} panel={phone ? undefined : head} /> : phone ? <>
        <div data-moves inert={!!threadId} className="push-under flex min-w-0 flex-1">{chat(botId, !!threadId)}</div>
        {threadId && <PhonePage key={threadId} to={botPath({ botId })}>{chat(threadId)}</PhonePage>}
      </> : chat(threadId ?? botId)}
      {!phone && threadsOpen && <ThreadsCard bot={bot.data} threadId={starting ? 'new' : threadId ?? bot.data.id} onClose={closeThreads} />}
    </div>
    {artifactPane.mounted && shownArtifact && <ArtifactDock onSheet={setSheet} bot={bot.data} artifactId={shownArtifact} row={row} enlarged={enlarged} closing={artifactPane.closing} tabs={tabBar} onEnlarge={setEnlarged} onClose={closeSplit}
      pane={paneOf(shownArtifact)} />}
    {hasBrowser && !computerTab && <ComputerWatch botId={data.id} onBrowsing={setBrowsing} />}
    </div></ChatParts></NotesMarkdown>
    {dialogs}
  </>
}

function Dialogs({ bot, dialog, detail, onClose }: { bot: Bot; dialog: BotDialog | undefined; detail: string | undefined; onClose?: () => void }) {
  const threadId = LAST_THREAD.get(bot.id) ?? bot.id
  const artifactId = LAST_ARTIFACT.get(bot.id)
  const close = onClose ?? (() => fromOtherPage() ? history.back() : navigate(artifactId ? artifactPath({ botId: bot.id, threadId, artifactId }) : threadRoute({ botId: bot.id, threadId })))
  switch (dialog) {
    case 'setup': return <SetupDialog bot={bot} tab={detail} onClose={close}><SetupChild bot={bot} /></SetupDialog>
    case 'new': return <NewBotDialog onClose={close} modelSteps={NewBotSteps} />
    case 'does': return <DoesDialog bot={bot} tab={detail === 'soul' ? 'soul' : 'instructions'} onClose={close} />
    case 'customize': return bot.canEdit ? <CustomizeDialog bot={bot} draft={detail === 'draft'} onClose={close} /> : null
    case 'routines': return <RoutinesDialog bot={bot} open={detail} onClose={close} />
    case 'memory': return <SetupDialog bot={bot} tab="memory" onClose={close} />
    case 'skills': return <SetupDialog bot={bot} tab="skills" onClose={close} skill={{
      id: detail,
      select: (id) => onClose ? open(id ? `skills:${id}` : 'skills') : navigate(botPath({ botId: bot.id, dialog, detail: id }), true),
    }} />
    case 'slack':
    case 'telegram':
    case 'discord': return <ChannelDialog bot={bot} kind={dialog} onClose={close} />
    case 'apps': return detail ? <ToolPermissionsDialog bot={bot} connectionId={detail} onClose={close} /> : null
    case 'activity':
    case 'keys': return <SetupDialog bot={bot} tab={dialog} onClose={close}><SetupChild bot={bot} /></SetupDialog>
    case 'webhooks': return <WebhooksDialog bot={bot} selected={detail} onClose={close} />
    case 'computer': return <Redirect to={artifactPath({ botId: bot.id, threadId, artifactId: COMPUTER_PANE })} />
    default: return null
  }
}

function SetupChild({ bot }: { bot: Bot }) {
  const [name = '', detail] = (useOpen() ?? '').split(':')
  const back = () => open()
  const step = stepOf(name)
  if (step) return <NewBotSteps step={step} signing={step === 'claude'} prepare={false} onSigned={back} />
  if (name === 'add-app') return <ForBot.Provider value={bot.id}><AddAppDialog onClose={back} /></ForBot.Provider>
  const dialog = BOT_DIALOGS.find((each) => each === name && each !== 'setup')
  return dialog ? <Dialogs bot={bot} dialog={dialog} detail={detail} onClose={back} /> : null
}

function useStoredFlag({ key, fallback }: { key: string; fallback: boolean }): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState(() => {
    try { return { '1': true, '0': false }[localStorage.getItem(key) ?? ''] ?? fallback } catch { return fallback }
  })
  const set = (next: boolean) => {
    setValue(next)
    try { localStorage.setItem(key, next ? '1' : '0') } catch { return }
  }
  return [value, set]
}
