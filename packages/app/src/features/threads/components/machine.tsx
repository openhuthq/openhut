import type { Agent } from '@openhut/common/agents/agent.ts'
import { Dot, type Tone } from '@/components/kit'
import { agentState } from '@/components/status-badge'
import { troubleOf } from '@/components/agent-status'
import { useComputers } from '@/lib/queries/computers'
import { useCloudUrl } from '@/lib/queries/setup'

const WORDS: Partial<Record<ReturnType<typeof agentState>, [Tone, string]>> = {
  running: ['on', 'Awake'],
  starting: ['wait', 'Starting'],
  asleep: ['off', 'Asleep'],
}

export function MachineChip({ agent }: { agent: Agent }) {
  const cloud = !!useCloudUrl()
  const computers = useComputers().data
  const computer = computers?.find((each) => agent.runsOn ? each.id === agent.runsOn : each.here)
  if (!computer) return null
  const name = cloud && computer.here ? 'OpenHut Cloud' : computer.name
  const [tone, word] = stateOf({ agent, online: computer.online })
  const size = computer.size && `${computer.size.cpus} CPU · ${computer.size.memoryGb} GB`
  return <p data-machine className="mx-auto mt-2 mb-0 flex max-w-[680px] items-center gap-1.5 px-1 text-[12px]/[16px] text-mute" role="status" aria-label={`${name}: ${word}`}>
    <span className="text-body">{name}</span><Dot tone={tone} /><span>{[word, size].filter(Boolean).join(' · ')}</span>
  </p>
}

function stateOf({ agent, online }: { agent: Agent; online: boolean }): [Tone, string] {
  if (!online) return ['off', 'Offline']
  const trouble = troubleOf(agent)
  if (trouble) return ['bad', trouble]
  return WORDS[agentState(agent)] ?? ['on', 'Awake']
}
