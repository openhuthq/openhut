import { useState } from 'react'
import { PlusSignIcon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { BackButton } from '@/components/push-list'
import { Face } from '@/components/agent-face'
import { StatusMark, type Mark } from '@/components/status-mark'
import { WorkingRing } from '@/components/sidebar-row'
import { HOVER, I, PICKED } from '@/components/kit'
import { agentPath, agentThreadsPath, threadRoute } from '@/config/paths'
import { useAgentThreads } from '@/app/routes/agent-panel'
import { HEAD_BUTTON } from '@/app/layout/sidebar'
import { useRenameThread, useThreads } from '@/features/threads/api/threads'
import { membersOf, RenameField, RowFaces, ThreadMenu, useArchiveWithUndo } from '@/features/threads/components/thread-list'
import { shownTitle, unread, type Row } from '@/features/threads/sidebar'
import { useAgents } from '@/lib/queries/agents'
import { agentWorking, useAgentsLive } from '@/lib/thread-live'
import { usePhoneBack } from '@/lib/layout'
import { ago } from '@/lib/format'
import { open } from '@/lib/router'
import { toastError } from '@/lib/toast'
import { cn } from '@/lib/utils'

const ROW = cn('flex h-[52px] w-full shrink-0 flex-col justify-center gap-0.5 rounded-[10px] px-3 text-left text-inherit no-underline data-popup-open:bg-picked phone:h-[60px]', HOVER)
const LABEL = 'flex h-8 shrink-0 items-end gap-1.5 px-3 pb-1 text-xs font-medium text-mute'

export function AgentThreads({ agentId, current, order, phone = false }: { agentId: string; current: string | undefined; order: string[]; phone?: boolean }) {
  const agents = useAgents().data ?? []
  const agent = agents.find((each) => each.id === agentId)
  const main = useThreads().data?.find((thread) => thread.id === agentId)
  const { rows } = useAgentThreads(agentId)
  const back = usePhoneBack()
  if (!agent) return null
  const fresh = phone ? `/threads/new?agent=${encodeURIComponent(agentId)}` : `${agentPath({ agentId })}?new`
  const groups = [
    { label: 'Needs you', rows: rows.filter(({ status }) => status === 'needs' || status === 'failed' || status === 'stopped'), tone: 'text-wait' },
    { label: 'Working', rows: rows.filter(({ status }) => status === 'working') },
    { label: 'Done', rows: rows.filter(({ status }) => !status || status === 'done') },
  ].filter((group) => group.rows.length)
  return <aside aria-label={`${agent.name} threads`} className="flex w-[264px] shrink-0 animate-[threadsin_.32s_cubic-bezier(.32,.72,0,1)] flex-col bg-sidebar motion-reduce:animate-none phone:w-full phone:animate-none">
    {phone && <div className="flex items-center pr-4"><BackButton label="Agents" onBack={back} /></div>}
    <header className="flex h-[60px] shrink-0 items-start gap-2 pt-3 pr-3 pl-[18px] phone:h-auto phone:items-baseline phone:px-4 phone:pt-2 phone:pb-1">
      <h2 className="m-0 min-w-0 truncate text-[15px]/8 font-semibold phone:text-[24px]/[32px]">{agent.name}</h2>
      <span className="shrink-0 text-xs/8 text-mute-2">{rows.length + 1} chats</span>
      <span className="flex-1" />
      <Tooltip label="New thread"><a href={fresh} aria-label="New thread" className={cn(HEAD_BUTTON, 'phone:size-11 phone:self-center phone:rounded-[10px]', current === 'new' && PICKED)}><I icon={PlusSignIcon} size={17} /></a></Tooltip>
    </header>
    {phone && <FaceStrip agents={order.flatMap((id) => agents.find((each) => each.id === id) ?? [])} agentId={agentId} />}
    <nav aria-label="Threads" className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-3 phone:pb-[calc(var(--safe-bottom)+24px)]">
      <div className={LABEL}>Pinned</div>
      <a href={agentPath({ agentId })} aria-current={current === agentId ? 'page' : undefined} className={cn(ROW, current === agentId && PICKED)}>
        <span className="truncate text-sm text-ink">Main chat</span>
        <span className="flex min-w-0 items-center gap-1.5"><Face agent={agent} size={16} /><span className="truncate text-[12.5px] text-mute">{main?.preview || `Your chat with ${agent.name}`}</span></span>
      </a>
      {groups.map((group) => <section key={group.label} aria-label={group.label} className="flex flex-col">
        <div className={cn(LABEL, group.tone)}><span className="flex-1">{group.label}</span><span className="font-normal text-mute-2 tabular-nums">{group.rows.length}</span></div>
        {group.rows.map((row) => <ThreadRow key={row.thread.id} row={row} agent={agent} active={current === row.thread.id} />)}
      </section>)}
      <Button type="button" variant="bare" onClick={() => open(`threads:${agentId}`)} className="mt-2 h-8 shrink-0 justify-start rounded-[10px] px-3 text-xs font-normal text-mute hover:bg-hover hover:text-ink">All threads and archived</Button>
    </nav>
  </aside>
}

function ThreadRow({ row, agent, active }: { row: Row; agent: Agent; active: boolean }) {
  const { thread, status } = row
  const agents = useAgents().data ?? []
  const [renaming, setRenaming] = useState(false)
  const rename = useRenameThread(thread)
  const archive = useArchiveWithUndo(thread)
  const others = membersOf(thread).filter((id) => id !== agent.id).flatMap((id) => agents.find((each) => each.id === id)?.name ?? [])
  const mark: Mark | null = status ?? (unread(thread) ? 'unread' : null)
  const done = (title: string | null) => {
    setRenaming(false)
    if (title) rename.mutate(title, { onError: toastError })
  }
  return <ThreadMenu thread={thread} onRename={() => setRenaming(true)} onArchive={archive.run}>
    <a href={threadRoute({ agentId: thread.agentId, threadId: thread.id })} aria-current={active ? 'page' : undefined} className={cn(ROW, active && PICKED)}>
      <span className="flex min-w-0 items-center gap-2">
        {renaming ? <RenameField title={thread.title} onDone={done} /> : <span className={cn('min-w-0 flex-1 truncate text-sm', status ? 'text-ink' : 'text-body')}>{shownTitle(thread.title)}</span>}
        {mark && <StatusMark mark={mark} size={14} />}
        <time dateTime={thread.updatedAt} className="shrink-0 text-xs text-mute-2 tabular-nums">{ago(thread.updatedAt)}</time>
      </span>
      <span className="flex min-w-0 items-center gap-1.5"><RowFaces ids={membersOf(thread)} /><span className="truncate text-[12.5px] text-mute">{others.length ? `With ${others.join(', ')}` : thread.preview}</span></span>
    </a>
  </ThreadMenu>
}

function FaceStrip({ agents, agentId }: { agents: Agent[]; agentId: string }) {
  const boards = useAgentsLive()
  return <nav aria-label="Switch agent" className="no-scrollbar flex shrink-0 gap-1.5 overflow-x-auto border-b-[0.5px] border-hair px-4 pt-2 pb-2.5">
    {agents.map((each) => <a key={each.id} href={agentThreadsPath({ agentId: each.id })} aria-label={each.name} aria-current={each.id === agentId ? 'page' : undefined}
      className={cn('grid size-[52px] shrink-0 place-items-center rounded-[14px]', each.id === agentId && 'bg-picked shadow-[inset_0_0_0_1px_var(--hair)]')}>
      <WorkingRing working={agentWorking(boards.get(each.id))}><Face agent={each} size={40} snug /></WorkingRing>
    </a>)}
  </nav>
}
