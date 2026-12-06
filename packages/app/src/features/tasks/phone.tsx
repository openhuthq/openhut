import { ArrowTurnBackwardIcon, CancelCircleIcon, UnfoldMoreIcon } from '@hugeicons/core-free-icons'
import type { Task, TaskState } from '@openhut/common/tasks.ts'
import { Face } from '@/components/agent-face'
import { EmptyState } from '@/components/empty-state'
import { ErrorNote } from '@/components/error-note'
import { I, MenuCard, Row, Rows } from '@/components/kit'
import { BackButton, SheetTitle } from '@/components/push-list'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuItem, DropdownMenuTrigger, LongPressMenu } from '@/components/ui/dropdown-menu'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ago } from '@/lib/format'
import { usePhoneBack } from '@/lib/layout'
import { useAgents } from '@/lib/queries/agents'
import { navigate, useSearch } from '@/lib/router'
import { toastError } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { useBoardTasks, useMoveTask, useTask } from '@/features/tasks/api'
import { StatusMark } from '@/components/status-mark'
import { Detail } from '@/features/tasks/components'
import { BOARD_LABEL, TASK_MARK, BOARD_STATES, boardColumns, canReopen, filterSearch, readFilter, STATE_LABEL, teammateOf, toggled, type Teammate } from '@/features/tasks/model'

const FILTER = 'grid size-11 place-items-center rounded-full border-0 bg-transparent text-hue-blue data-popup-open:bg-hover'

export function PhoneTasks() {
  const back = usePhoneBack()
  const agents = useAgents().data ?? []
  const tasks = useBoardTasks()
  const search = useSearch()
  const filter = readFilter(search)
  const shown = (tasks.data ?? []).filter((task) => !filter.agent.length || filter.agent.includes(task.agentId))
  const columns = boardColumns({ tasks: shown })
  const state = filter.status[0] ?? columns.find((column) => column.tasks.length)?.state ?? 'blocked'
  const column = columns.find((each) => each.state === state)
  const pick = (next: { status?: TaskState[]; agent?: string[] }) => navigate(`/tasks${filterSearch({ ...filter, ...next })}`, true)
  const usable = new Map(agents.map((agent) => [agent.id, agent]))
  const people = [...new Map((tasks.data ?? []).map((task) => [task.agentId, teammateOf({ task, agents: usable })])).values()].sort((a, b) => a.name.localeCompare(b.name))
  return <section aria-label="Tasks" className="flex min-w-0 flex-1 flex-col bg-sidebar">
    <div className="flex items-center pr-2">
      <BackButton label="Home" onBack={() => back?.()} />
      {people.length > 1 && <DropdownMenu>
        <DropdownMenuTrigger aria-label="Filter by agent" className={cn(FILTER, 'ml-auto', filter.agent.length > 0 && 'bg-[color-mix(in_oklch,var(--hue-blue)_14%,transparent)]')}>
          <svg aria-hidden viewBox="0 0 16 16" width={20} height={20} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M2.5 4.5h11M4.75 8h6.5M7 11.5h2" /></svg>
        </DropdownMenuTrigger>
        <MenuCard label="Agents">{people.map((agent) => <DropdownMenuCheckboxItem key={agent.id} closeOnClick={false} checked={filter.agent.includes(agent.id)} onCheckedChange={() => pick({ agent: toggled({ list: filter.agent, value: agent.id }) })}>
          <Face agent={agent} size={20} /><span className="min-w-0 truncate">{agent.name}</span>
        </DropdownMenuCheckboxItem>)}</MenuCard>
      </DropdownMenu>}
    </div>
    <SheetTitle title="Tasks" done={false} />
    <ErrorNote message={tasks.error?.message} />
    {tasks.data && !tasks.data.length
      ? <EmptyState mood="asleep" line="No tasks yet. When an agent takes on work, it shows up here." className="m-auto px-8 text-center" />
      : <>
        <div className="no-scrollbar shrink-0 overflow-x-auto px-4 pt-1 pb-3 [mask-image:linear-gradient(to_right,#000_calc(100%-32px),transparent)]">
          <ToggleGroup variant="pill" className="w-max flex-nowrap pr-4" value={state} onPick={(value) => pick({ status: [value as TaskState] })} aria-label="Status">
            {BOARD_STATES.map((each) => <ToggleGroupItem key={each} value={each} className="h-9 shrink-0 gap-1.5 px-3.5 text-[15px]">
              <StatusMark mark={TASK_MARK[each]} size={14} /><span className="ml-1.5">{BOARD_LABEL[each]}</span><span className="ml-1.5 tabular-nums opacity-60">{columns.find((one) => one.state === each)?.tasks.length ?? 0}</span>
            </ToggleGroupItem>)}
          </ToggleGroup>
        </div>
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(var(--safe-bottom)+24px)]">
          {column?.tasks.length
            ? <Rows>{column.tasks.map((task) => <TaskRow key={task.id} task={task} agent={teammateOf({ task, agents: usable })} canEdit={usable.get(task.agentId)?.canEdit ?? false} />)}</Rows>
            : <p className="m-0 py-10 text-center text-[15px] text-mute">Nothing in {BOARD_LABEL[state] ?? STATE_LABEL[state]}.</p>}
        </div>
      </>}
  </section>
}

function TaskRow({ task, agent, canEdit }: { task: Task; agent: Teammate; canEdit: boolean }) {
  const move = useMoveTask(task.id)
  const row = <div><Row icon={<span className="-m-1.5 grid"><Face agent={agent} size={34} /></span>} title={task.title} note={task.state === 'blocked' && task.blockedOn ? `${agent.name}: ${task.blockedOn}` : `${agent.name} · ${ago(task.updatedAt)} ago`} onClick={() => navigate(`/tasks/${encodeURIComponent(task.id)}`)} /></div>
  if (!canEdit) return row
  return <LongPressMenu menu={canReopen(task.state)
    ? <DropdownMenuItem onClick={() => move.mutate('todo', { onError: toastError })}><I icon={ArrowTurnBackwardIcon} size={16} />Reopen</DropdownMenuItem>
    : <DropdownMenuItem variant="destructive" onClick={() => move.mutate('canceled', { onError: toastError })}><I icon={CancelCircleIcon} size={16} />Cancel task</DropdownMenuItem>}>{row}</LongPressMenu>
}

export function PhoneTask({ taskId }: { taskId: string }) {
  const back = usePhoneBack()
  const task = useTask(taskId)
  const move = useMoveTask(taskId)
  const usable = useAgents().data?.find((each) => each.id === task.data?.agentId)
  const agent = task.data && (usable ?? teammateOf({ task: task.data, agents: new Map() }))
  const data = task.data
  return <section aria-label="Task" className="flex min-w-0 flex-1 flex-col bg-sidebar">
    <div className="flex items-center"><BackButton label="Tasks" onBack={() => back?.()} /></div>
    <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto pb-[calc(var(--safe-bottom)+24px)]">
      <ErrorNote message={task.error?.message} />
      {data && <div className="px-4 pt-2"><Rows><DropdownMenu>
        <DropdownMenuTrigger disabled={!usable?.canEdit || move.isPending} aria-label={`Status: ${STATE_LABEL[data.state]}`} className="flex min-h-12 w-full items-center gap-4 border-0 bg-transparent px-3.5 text-left text-[16px] text-ink">
          <span className="grid w-7 place-items-center"><StatusMark mark={TASK_MARK[data.state]} size={20} /></span>
          <span className="flex-1">Status</span>
          <span className="flex items-center gap-1.5 text-mute">{move.isPending ? 'Saving…' : STATE_LABEL[data.state]}{usable?.canEdit && <I icon={UnfoldMoreIcon} size={14} />}</span>
        </DropdownMenuTrigger>
        <MenuCard label="Status">
          {canReopen(data.state)
            ? <DropdownMenuItem onClick={() => move.mutate('todo', { onError: toastError })}><I icon={ArrowTurnBackwardIcon} size={16} />Reopen</DropdownMenuItem>
            : <DropdownMenuItem variant="destructive" onClick={() => move.mutate('canceled', { onError: toastError })}><I icon={CancelCircleIcon} size={16} />Cancel task</DropdownMenuItem>}
        </MenuCard>
      </DropdownMenu></Rows></div>}
      {data && agent && <Detail agent={agent} task={data} wide={false} notes={!!usable} />}
    </div>
  </section>
}
