import type { ReactNode } from 'react'
import { ArrowExpand01Icon, ArrowShrink01Icon, Cancel01Icon, CloudIcon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { AGENT_BOX } from '@openhut/common/agents/box.ts'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { Dot, I, ICON_BUTTON, TABS_HEAD, type Tone } from '@/components/kit'
import { useThreads } from '@/features/threads/api/threads'
import { useRows } from '@/features/threads/components/thread-list'
import { repliedAt, sideThreads } from '@/features/threads/sidebar'
import { memberOf } from '@/lib/places'
import { cn } from '@/lib/utils'
import { DEVICE_ICONS } from '@/lib/computers'
import { useCloudUrl } from '@/lib/queries/setup'

export const COMPUTER_PANE = 'computer'

export function useAgentThreads(agentId: string) {
  const threads = useThreads()
  const all = sideThreads((threads.data ?? []).filter((thread) => thread.id !== agentId && memberOf({ thread, agentId })))
  const rows = useRows([...all].sort((one, other) => Date.parse(repliedAt(other)) - Date.parse(repliedAt(one))))
  return { rows }
}

export function HeadIcon({ icon, label, active, badge, onClick }: { icon: IconSvgElement; label: string; active: boolean; badge?: ReactNode; onClick: () => void }) {
  return <Tooltip label={label}><Button type="button" variant="bare" aria-label={label} aria-pressed={active} onClick={onClick} className={cn(ICON_BUTTON, 'relative size-7 rounded-md phone:text-ink phone:[&_svg]:size-5', active ? 'bg-picked text-ink' : 'text-mute hover:text-ink')}>
    <I icon={icon} size={15} />{badge}
  </Button></Tooltip>
}

function useMachine(agent: Agent) {
  const cloud = !!useCloudUrl()
  const memoryGb = (agent.browser ? AGENT_BOX.browserMemoryMib : AGENT_BOX.memoryMib) / 1024
  return { icon: cloud ? CloudIcon : DEVICE_ICONS.server, where: cloud ? 'Cloud' : 'This server', cpus: `${AGENT_BOX.cpus} vCPU`, memory: `${memoryGb} GB` }
}

function stateOf({ agent, browsing }: { agent: Agent; browsing: boolean }): [Tone | undefined, string] {
  if (agent.asleep) return [undefined, 'Asleep']
  if (agent.health === 'starting') return ['wait', 'Starting']
  if (agent.health === 'not_answering' || agent.health === 'setup_failed' || agent.health === 'no_seat') return ['bad', 'Not answering']
  return ['on', browsing ? 'Browsing' : 'Awake']
}

export function ComputerDot({ agent, browsing }: { agent: Agent; browsing: boolean }) {
  const [tone] = stateOf({ agent, browsing })
  return <span className="absolute top-1.5 right-1.5 grid size-2.5 place-items-center rounded-full bg-canvas"><Dot tone={tone ?? 'off'} /></span>
}

// The computer as a tab in the split: its specs, then the live view.
export function ComputerPane({ agent, browsing, preview, sheet, enlarged, tabs, onEnlarge, onTakeOver, onClose }: { agent: Agent; browsing: boolean; preview?: ReactNode; sheet?: boolean; enlarged?: boolean; tabs?: ReactNode; onEnlarge?: (enlarged: boolean) => void; onTakeOver?: () => void; onClose: () => void }) {
  const machine = useMachine(agent)
  const [tone, word] = stateOf({ agent, browsing })
  const specs: [string, ReactNode][] = [
    ['Status', <span className="flex items-center gap-1.5"><Dot tone={tone ?? 'off'} />{word}</span>],
    ['Runs on', <span className="flex items-center gap-1.5"><I icon={machine.icon} size={14} className="text-mute" />{machine.where}</span>],
    ['CPU', machine.cpus],
    ['Memory', agent.browser ? `${machine.memory} · browser on` : machine.memory],
  ]
  return <div className="flex min-h-0 w-full flex-1 flex-col bg-card">
    <header className={cn('flex shrink-0 items-center gap-2 border-b border-hair', sheet ? 'h-12 px-2' : cn(TABS_HEAD, !tabs && 'pl-3'))}>
      {sheet && <Button variant="ghost" type="button" size="icon" className="text-ink" aria-label="Close" title="Close" onClick={onClose}><I icon={Cancel01Icon} size={20} /></Button>}
      {tabs ?? <span className={cn('min-w-0 truncate font-medium', sheet && 'text-[17px] font-semibold')}>Computer</span>}
      <span className="flex-1" />
      {onEnlarge && <Button variant="ghost" type="button" size="icon" className="text-ink" aria-label={enlarged ? 'Shrink' : 'Enlarge'} title={enlarged ? 'Shrink' : 'Enlarge'} onClick={() => onEnlarge(!enlarged)}><I icon={enlarged ? ArrowShrink01Icon : ArrowExpand01Icon} size={16} /></Button>}
      {!sheet && <Button variant="ghost" type="button" size="icon" className="text-ink" aria-label="Close the split" title="Close the split" onClick={onClose}><I icon={Cancel01Icon} size={16} /></Button>}
    </header>
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5">
      <div className="flex items-center gap-4 rounded-xl border border-hair bg-sidebar px-4 py-3.5">
        <dl className="m-0 grid min-w-0 flex-1 grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-x-4.5 gap-y-2">
          {specs.map(([label, value]) => <div key={label} className="flex min-w-0 flex-col gap-px text-[13px]/[19px]"><dt className="text-xs text-mute-2">{label}</dt><dd className="m-0 truncate">{value}</dd></div>)}
        </dl>
        {onTakeOver && <Button type="button" variant="secondary" size="sm" onClick={onTakeOver}>Take over</Button>}
      </div>
      {preview && <div className="overflow-hidden rounded-xl border border-hair [&_section]:bg-transparent">{preview}</div>}
    </div>
  </div>
}
