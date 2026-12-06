import type { ReactNode } from 'react'
import { useResizable } from '@/components/resize-handle'
import { ArrowExpand01Icon, ArrowShrink01Icon, Cancel01Icon, ComputerIcon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Task } from '@openhut/common/tasks.ts'
import { Button } from '@/components/ui/button'
import { Face } from '@/components/agent-face'
import { Dot, HOVER, I } from '@/components/kit'
import { agentState } from '@/components/status-badge'
import { StatusMark } from '@/components/status-mark'
import { agentPath } from '@/config/paths'
import { ThreadFaces } from '@/features/threads/components/thread-list'
import { useAgents } from '@/lib/queries/agents'
import { shownTitle } from '@/features/threads/sidebar'
import { TASK_MARK } from '@/features/tasks/model'
import { Detail } from '@/features/tasks/components'
import { useTask } from '@/features/tasks/api'
import { ErrorNote } from '@/components/error-note'
import { cn } from '@/lib/utils'

const ROW = cn('flex h-9 w-full shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-[14px] font-normal text-ink no-underline', HOVER)

export function AgentPanel({ agent, tasks, computer, tabs, tab, wide, onWide, onTab, onCloseTab }: {
  agent: Agent; tasks: Task[] | undefined; computer?: ReactNode; tabs: string[]; tab: string; wide: boolean; onWide: () => void; onTab: (key: string) => void; onCloseTab: (key: string) => void
}) {
  const titleOf = (key: string) => ({ computer: 'Computer' } as Record<string, string>)[key] ?? tasks?.find((task) => `task:${task.id}` === key)?.title ?? 'Task'
  const markOfTab = (key: string) => tasks?.find((task) => `task:${task.id}` === key)?.state
  const taskId = tab.startsWith('task:') ? tab.slice(5) : undefined
  const size = useResizable({ key: 'openhut.agentPanelWidth', label: 'Resize panel', min: 320, room: 480, edge: 'left' })
  const sized = !wide && size.sized
  return <aside aria-label={agent.name} style={size.style} className={cn(FLOAT, 'relative [view-transition-name:agent-panel]', wide && 'min-w-0 flex-1', sized && 'w-(--resized)', !wide && !sized && 'w-[clamp(380px,40vw,640px)]')}>
    {!wide && size.handle}
    <div role="tablist" aria-label="Panel" className="flex h-12 shrink-0 items-center gap-1 border-b-[0.5px] border-hair pr-2 pl-2">
      <span className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
        {tabs.map((key) => {
          const state = markOfTab(key)
          return <TabButton key={key} picked={tab === key} onClick={() => onTab(key)} onClose={() => onCloseTab(key)} label={titleOf(key)}>
            {key === 'computer' && <I icon={ComputerIcon} size={14} className="text-mute" />}
            {state && <StatusMark mark={TASK_MARK[state]} size={14} />}
          </TabButton>
        })}
      </span>
      <Button type="button" variant="bare" aria-label={wide ? 'Shrink panel' : 'Expand panel'} title={wide ? 'Shrink' : 'Expand'} onClick={onWide} className={cn('grid size-8 shrink-0 place-items-center rounded-lg p-0 text-mute hover:text-ink', HOVER)}><I icon={wide ? ArrowShrink01Icon : ArrowExpand01Icon} size={15} /></Button>
    </div>
    {taskId && <TaskBody key={taskId} agent={agent} taskId={taskId} wide={wide} />}
    {computer && <div hidden={tab !== 'computer'} className="flex min-h-0 flex-1 flex-col p-3">
      {computer}
    </div>}
  </aside>
}

function TabButton({ picked, label, onClick, onClose, children }: { picked: boolean; label: string; onClick: () => void; onClose: () => void; children: ReactNode }) {
  return <span role="tab" aria-selected={picked} className={cn('group/tab flex h-8 max-w-[180px] shrink-0 items-center gap-1.5 rounded-lg pr-1 pl-2 text-[13px]', picked ? 'bg-soft text-ink' : 'text-mute hover:bg-hover hover:text-ink')}>
    <Button type="button" variant="bare" onClick={onClick} className="flex h-auto min-w-0 items-center gap-1.5 p-0 font-normal text-inherit">{children}<span className="truncate">{label}</span></Button>
    <Button type="button" variant="bare" aria-label={`Close ${label}`} onClick={onClose} className="grid size-5 shrink-0 place-items-center rounded p-0 text-mute opacity-0 group-hover/tab:opacity-100 group-aria-selected/tab:opacity-100 hover:text-ink"><I icon={Cancel01Icon} size={12} /></Button>
  </span>
}

const FLOAT = 'flex shrink-0 flex-col overflow-hidden border-l border-hair bg-canvas'

function TaskBody({ agent, taskId, wide }: { agent: Agent; taskId: string; wide: boolean }) {
  const task = useTask(taskId)
  return <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto">
    <ErrorNote message={task.error?.message} />
    {task.data && <Detail agent={agent} task={task.data} wide={wide} />}
  </div>
}


function Section({ title, onMore, children }: { title?: string; onMore?: () => void; children: ReactNode }) {
  return <section aria-label={title} className="flex flex-col gap-1">
    {title && <div className="flex h-7 items-center px-2.5">
      <h3 className="m-0 text-[12px]/[16px] font-medium text-mute">{title}</h3>
      {onMore && <Button type="button" variant="bare" onClick={onMore} className="ml-auto h-6 px-1.5 text-[12px] font-normal text-mute hover:text-ink">See all</Button>}
    </div>}
    {children}
  </section>
}

export function SpacePanel({ thread }: { thread: { title: string; members: string[] } }) {
  const name = shownTitle(thread.title)
  const all = useAgents().data ?? []
  const agents = thread.members.flatMap((id) => all.find((agent) => agent.id === id) ?? [])
  return <aside aria-label={name} className={cn(FLOAT, 'w-[340px]')}>
    <div className="flex h-[60px] shrink-0 items-center gap-2.5 pr-3 pl-[22px]">
      <ThreadFaces ids={agents.map((agent) => agent.id)} size={32} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[14px]/[18px] font-medium text-ink">{name}</span>
        <span className="truncate text-[12px]/[16px] text-mute">One shared chat · tag an agent with @</span>
      </span>
    </div>
    <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 pt-2 pb-4">
      <Section title="Agents">
        {agents.map((agent) => <a key={agent.id} href={agentPath({ agentId: agent.id })} className={ROW}>
          <Face agent={agent} size={20} snug /><span className="min-w-0 flex-1 truncate">{agent.name}</span>{agentState(agent) === 'running' && <Dot tone="on" role="img" aria-label="Running" title="Running" />}
        </a>)}
      </Section>
    </div>
  </aside>
}

