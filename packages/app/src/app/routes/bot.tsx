import { settled } from '@/lib/grant-list'
import { overlayOpen } from '@/lib/overlay'
import { usePhoneBack } from '@/lib/layout'
import { SceneLoading } from '@/components/empty-art'
import { PhoneHeader } from '@/components/push-list'
import { stepOf } from '@/lib/models'
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ComputerIcon } from '@hugeicons/core-free-icons'
import { SplitPanel, type PaneProps } from '@/components/split-panel'
import { PaneHead } from '@/components/window'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { LoadError } from '@/components/error-note'
import { ErrorBoundary } from '@/components/error-boundary'
import { useQueryClient } from '@tanstack/react-query'
import { Missing } from '@/app/missing'
import { BOT_DIALOGS, botPath, artifactPath, goneBotPath, THREAD_PREFIX, threadRoute, type BotDialog } from '@/config/paths'
import { fromOtherPage, hasParentEntry, routeOf } from '@/app/routes'
import { useLast, usePresence } from '@/lib/motion'
import { useBot, useBots } from '@/db/bots'
import { useAppForPage } from '@/db/team-apps'
import { ASKS } from '@/app/ask-slots'
import { RequestError } from '@/lib/api-client'
import { BOTS_KEY } from '@/lib/query-keys'
import { PHONE, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'
import { navigate, open, Redirect, useOpen, usePath, useSearch } from '@/lib/router'
import { ArtifactCardLink, ArtifactName, ArtifactPane, NotesMarkdown } from '@/features/artifacts'
import { ChannelDialog, CustomizeDialog, DoesDialog, NewBotDialog, SetupDialog, SyncFace } from '@/features/bots'
import { BrowserFloat, COMPUTER_PANE, ComputerDot, ComputerEmpty, ComputerPane, ComputerView } from '@/features/computer'
import { AddConnectionDialog, ForBot, ToolPermissionsDialog } from '@/features/connections'
import { NewBotSteps } from '@/features/models'
import { RoutinesDialog } from '@/features/routines'
import { Starters } from '@/features/templates'
import { Chat, ChatMarkdown, ChatParts, FILE_PREFIX, FilePane, HeadIcon, TABLE_PREFIX, TablePane, type OpenTable, ThreadPane } from '@/features/threads'
import { WebhooksDialog } from '@/features/webhooks'


const taskParts = { Artifact: ArtifactCardLink, ArtifactName }

const LAST_THREAD = new Map<string, string>()
const LAST_ARTIFACT = new Map<string, string>()

export function BotView({ botId, threadId: routeThread, artifactId: routeArtifact, dialog, detail }: { botId: string; threadId?: string; artifactId?: string; dialog: BotDialog | undefined; detail: string | undefined }) {
  if (!dialog && routeThread) LAST_THREAD.set(botId, routeThread)
  if (!dialog && !routeThread) LAST_THREAD.delete(botId)
  if (!dialog && routeArtifact) LAST_ARTIFACT.set(botId, routeArtifact)
  if (!dialog && !routeArtifact) LAST_ARTIFACT.delete(botId)
  const threadId = routeThread ?? (dialog ? LAST_THREAD.get(botId) : undefined)
  // A dialog's URL has no artifact, so the open one is remembered and the right pane stays put.
  const inside = routeArtifact ?? (dialog ? LAST_ARTIFACT.get(botId) : undefined)
  // The main chat always stays put. A thread opens beside it, and what a thread opens is one level deeper.
  const threadPane = threadId && `${THREAD_PREFIX}${botId}/${threadId}`
  const artifactId = inside ?? threadPane
  const fetched = useBot(botId)
  const last = useLast(fetched.data)
  // A list placeholder or a previous bot cannot grant access to private data.
  const known = settled(fetched) ? last : last && { ...last, canEdit: false, canManage: false }
  const bot = { ...fetched, data: last?.id === botId ? known : undefined }
  const bots = useBots()
  const client = useQueryClient()
  const gone = bot.error instanceof RequestError && bot.error.status === 404
  useEffect(() => { if (gone) void client.invalidateQueries({ queryKey: BOTS_KEY }) }, [gone, client])
  const away = gone && bots.data && !bots.isFetching ? goneBotPath({ botId, listed: bots.data.map((each) => each.id) }) : undefined
  const { refetch } = bot
  const moved = gone && !!bots.data && !bots.isFetching && !away
  useEffect(() => { if (moved) void refetch() }, [moved, bots.dataUpdatedAt, refetch])
  const phone = useMedia(PHONE)
  const narrow = useMedia('(max-width: 900px)')
  const back = usePhoneBack()
  const opening = useOpen()
  // Settings opens over this page and has windows of its own.
  const overlay = routeOf(usePath()).page === 'bot' ? opening : null
  const [opened = '', linkedDetail] = (overlay ?? '').split(':')
  const linked = BOT_DIALOGS.find((each) => each === opened)
  const [row, setRow] = useState<HTMLDivElement | null>(null)
  const [sheet, setSheet] = useState(false)
  const [full, setFull] = useState<string>()
  const enlarged = !!artifactId && full === artifactId
  const enlarge = (on: boolean) => setFull(on ? artifactId : undefined)
  useEffect(() => setFull((id) => id === artifactId ? id : undefined), [artifactId])
  const leave = () => {
    const parent = threadRoute({ botId, threadId: inside && threadId ? threadId : botId })
    if (hasParentEntry(history.state?.from, parent)) history.back()
    else navigate(parent, true)
  }
  const asked = new URLSearchParams(useSearch()).get('app') ?? undefined
  const app = useAppForPage(artifactId?.startsWith('art_') ? artifactId : asked)
  const about = app?.artifact ? { id: app.artifact, title: app.title } : undefined
  const artifactPane = usePresence(!!artifactId)
  const shownArtifact = useLast(artifactId)
  const [browsing, setBrowsing] = useState(false)
  const [floating, setFloating] = useState(false)
  const clearFloating = useCallback(() => setFloating(false), [])
  useEffect(() => { setFloating(false) }, [botId])
  useEffect(() => { if (artifactId === COMPUTER_PANE) setFloating(false) }, [artifactId])
  const viewing = !!artifactId
  const opener = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (phone || !row) return
    if (viewing) {
      const active = document.activeElement
      opener.current = active instanceof HTMLElement && row.contains(active) ? active : null
    } else if (artifactPane.closing) {
      const target = opener.current?.isConnected ? opener.current : row.querySelector('textarea')
      if (document.activeElement?.tagName !== 'TEXTAREA') target?.focus({ preventScroll: true })
      opener.current = null
    }
  }, [phone, row, viewing, artifactPane.closing])
  const close = () => {
    enlarge(false)
    leave()
  }
  // An empty area of the preview can leave focus on the document body.
  const escape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || event.isComposing) return
    if (event.target !== document.body && !(event.target instanceof Node && row?.contains(event.target))) return
    if (overlayOpen()) return
    if (enlarged) enlarge(false)
    else if (viewing) close()
    else return
    event.preventDefault()
  })
  useEffect(() => {
    if (phone || !row || !viewing) return
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [phone, row, viewing])
  const computerMounted = artifactPane.mounted && shownArtifact === COMPUTER_PANE
  const [table, keepTable] = useState<OpenTable>()
  useEffect(() => { if (!artifactPane.mounted || !shownArtifact?.startsWith(TABLE_PREFIX)) keepTable(undefined) }, [artifactPane.mounted, shownArtifact])
  const parts = useMemo(() => ({ ...taskParts, keepTable }), [])
  if (away) return <Missing to={away} title="You can’t open that bot" note="It was deleted, or it isn’t shared with you." />
  if (!bot.data) return <div className="flex min-w-0 flex-1 phone:flex-col">
    {phone && <PhoneHeader back label="Bot" title="Bot" onClose={back} />}
    <section className="grid flex-1 place-items-center bg-canvas">{bot.isPending && <SceneLoading />}{!gone && <LoadError of={fetched} />}</section>
  </div>
  if (dialog === 'customize' && settled(fetched) && !bot.data.canEdit) return <Redirect to={botPath({ botId })} />
  const dialogs = dialog || !linked ? <Dialogs bot={bot.data} dialog={dialog} detail={detail} /> : <Dialogs bot={bot.data} dialog={linked} detail={linkedDetail} onClose={() => open()} />
  const pick = (id: string) => navigate(artifactPath({ botId, threadId: threadId ?? botId, artifactId: id }), !!artifactId)
  const computerOpen = artifactId === COMPUTER_PANE
  const toggleComputer = () => computerOpen ? close() : pick(COMPUTER_PANE)
  const data = bot.data
  const watched = data.canEdit && data.browser
  const modal = !!dialog || !!overlay
  const coveredByPreview = viewing && (phone || narrow || sheet || enlarged)
  const paneOf = (id: string) => {
    if (id === COMPUTER_PANE) return (props: PaneProps) => watched
      ? <ComputerView bot={data} control={watched} sheet={props.sheet} onFloat={() => { setFloating(true); close() }} onBrowsing={setBrowsing}>{({ screen, headerActions, status, full }) => <ComputerPane preview={screen} headerActions={headerActions} status={status} sheet={props.sheet} bare={full} enlarged={props.enlarged} onEnlarge={props.onEnlarge} onClose={props.onClose} />}</ComputerView>
      : <ComputerPane preview={<ComputerEmpty bot={data} />} {...props} />
    if (id.startsWith(FILE_PREFIX)) return (props: PaneProps) => <FilePane key={id} botId={botId} botName={data.name} asleep={data.asleep} threadId={threadId ?? botId} id={id} {...props} />
    if (id.startsWith(TABLE_PREFIX)) return (props: PaneProps) => <TablePane key={id} opened={table} botId={botId} threadId={threadId ?? botId} id={id.slice(TABLE_PREFIX.length)} {...props} />
    if (id.startsWith(THREAD_PREFIX)) {
      const [leadId, tracked] = id.slice(THREAD_PREFIX.length).split('/')
      const lead = bots.data?.find((each) => each.id === leadId)
      if (!lead) return (props: PaneProps) => <div className="flex min-w-0 flex-1 flex-col">
        {phone ? <PhoneHeader title="Details" label="Details" onClose={props.onClose} /> : <PaneHead {...props} title="Details" />}
        {!bots.isPending && <p className="px-4">These details are unavailable.</p>}
      </div>
      return (props: PaneProps) => <ThreadPane covered={modal || artifactPane.closing} key={id} bot={lead} threadId={tracked} asks={ASKS} {...props} />
    }
    return (props: PaneProps) => <ArtifactPane key={id} bot={data} artifactId={id} {...props} />
  }
  const threadOpen = shownArtifact?.startsWith(THREAD_PREFIX)
  const untitled = [COMPUTER_PANE, FILE_PREFIX, TABLE_PREFIX, THREAD_PREFIX].some((prefix) => shownArtifact?.startsWith(prefix))
  const float = watched && !computerMounted && <BrowserFloat bot={data} forced={floating} onClearForced={clearFloating} onBrowsing={setBrowsing} onDock={() => pick(COMPUTER_PANE)} onFull={() => { setFull(COMPUTER_PANE); pick(COMPUTER_PANE) }} />
  const chat = (id: string) => <ErrorBoundary key={id}><Chat covered={modal || coveredByPreview} bot={data} threadId={id} about={coveredByPreview ? undefined : about} asks={ASKS} actions={actions} float={float} starters={(fill) => <Starters about={data.about} onPick={fill} />}
    onTitle={phone ? () => navigate(botPath({ botId, dialog: 'setup' })) : undefined} /></ErrorBoundary>
  const actions = <>
    {(data.browser || data.canEdit) && <HeadIcon icon={ComputerIcon} label="Computer" active={!phone && computerOpen} onClick={toggleComputer} badge={<ComputerDot bot={bot.data} browsing={browsing} />} />}
  </>
  return <>
    <SyncFace bot={bot.data} />
    {(modal || (coveredByPreview && untitled)) && <title>{`${data.name} · OpenHut`}</title>}
    <NotesMarkdown value={ChatMarkdown}><ChatParts value={parts}><div ref={phone && !artifactPane.mounted ? undefined : setRow} className="relative flex min-w-0 flex-1">
    <div className={cn('group/chat flex min-w-0 flex-1 overflow-hidden', enlarged ? 'invisible absolute inset-0' : 'relative')}>
      {chat(botId)}
    </div>
    {artifactPane.mounted && shownArtifact && <SplitPanel activity={threadOpen} fitVisible={computerMounted} onSheet={setSheet} row={row} enlarged={enlarged} closing={artifactPane.closing} onEnlarge={enlarge} onClose={close}>
      {paneOf(shownArtifact)}
    </SplitPanel>}
    </div></ChatParts></NotesMarkdown>
    {dialogs}
  </>
}

function Dialogs({ bot, dialog, detail, onClose }: { bot: Bot; dialog: BotDialog | undefined; detail: string | undefined; onClose?: () => void }) {
  const threadId = LAST_THREAD.get(bot.id) ?? bot.id
  const artifactId = LAST_ARTIFACT.get(bot.id)
  const parent = artifactId ? artifactPath({ botId: bot.id, threadId, artifactId }) : threadRoute({ botId: bot.id, threadId })
  const close = onClose ?? (() => fromOtherPage() || hasParentEntry(history.state?.from, parent) ? history.back() : navigate(parent, true))
  switch (dialog) {
    case 'setup': return detail === 'memory' ? <Redirect to="/settings/memory" /> : <SetupDialog bot={bot} tab={detail} onClose={close}><SetupChild bot={bot} /></SetupDialog>
    case 'new': return <NewBotDialog onClose={close} modelSteps={NewBotSteps} />
    case 'does': return <DoesDialog bot={bot} tab={detail === 'soul' ? 'soul' : 'instructions'} onClose={close} />
    case 'customize': return bot.canEdit ? <CustomizeDialog bot={bot} draft={detail === 'draft'} onClose={close} /> : null
    case 'routines': return <RoutinesDialog bot={bot} open={detail} onClose={close} />
    case 'memory': return <Redirect to="/settings/memory" />
    case 'skills': return <SetupDialog bot={bot} tab="skills" onClose={close} skill={{
      id: detail,
      select: (id) => onClose ? open(id ? `skills:${id}` : 'skills') : navigate(botPath({ botId: bot.id, dialog, detail: id }), true),
    }} />
    case 'slack':
    case 'telegram':
    case 'discord': return <ChannelDialog bot={bot} kind={dialog} onClose={close} />
    case 'connections': return detail ? <ToolPermissionsDialog bot={bot} connectionId={detail} onClose={close} /> : <Redirect to={botPath({ botId: bot.id, dialog: 'setup', detail: 'connections' })} />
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
  if (name === 'add-connection') return <ForBot.Provider value={bot.id}><AddConnectionDialog onClose={back} /></ForBot.Provider>
  const dialog = BOT_DIALOGS.find((each) => each === name && each !== 'setup')
  return dialog ? <Dialogs bot={bot} dialog={dialog} detail={detail} onClose={back} /> : null
}
