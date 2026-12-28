import type { Bot } from '../bots/bot.ts'
import type { LiveBotBoard } from '../live.ts'
import type { Thread } from './thread.ts'

type Tile = Pick<Bot, 'id' | 'featured' | 'createdAt'>
type Summary = Pick<Thread, 'id' | 'agentId' | 'ends' | 'sends' | 'turns' | 'activeWork' | 'status' | 'createdAt' | 'archived'>

export function botOrder({ threads, boards }: { threads: Summary[]; boards: ReadonlyMap<string, LiveBotBoard> }) {
  const working = new Set<string>()
  const latest = new Map<string, number>()
  const record = (id: string, at: string) => {
    const time = Date.parse(at)
    if (time > (latest.get(id) ?? 0)) latest.set(id, time)
  }

  for (const [id, board] of boards) {
    if (board.activity === 'working') working.add(id)
    for (const { agent, startedAt } of board.threads ?? []) {
      if (agent.state === 'idle' || (agent.agentId && agent.agentId !== id)) continue
      working.add(id)
      if (startedAt) record(id, startedAt)
    }
  }

  for (const thread of threads) {
    if (thread.archived) continue
    const { id, agentId, ends, sends, turns } = thread
    for (const end of ends) record(end.agentId, end.at)
    for (const send of sends ?? []) record(send.agentId, send.at)
    if (id !== agentId && !sends?.length && !ends.length) record(agentId, thread.createdAt)
    for (const turn of turns ?? []) {
      if (turn.state !== 'running') continue
      if (!boards.has(turn.agentId)) working.add(turn.agentId)
      if (working.has(turn.agentId)) record(turn.agentId, turn.startedAt)
    }
    if (!boards.has(agentId) && !turns?.length && (thread.activeWork || thread.status === 'working')) working.add(agentId)
  }

  const activeAt = ({ id, createdAt }: Tile) => Math.max(latest.get(id) ?? 0, Date.parse(createdAt))
  function compare(a: Tile, b: Tile) {
    if (a.featured || b.featured) return Number(!!b.featured) - Number(!!a.featured)
    return Number(working.has(b.id)) - Number(working.has(a.id))
      || activeAt(b) - activeAt(a)
      || Date.parse(a.createdAt) - Date.parse(b.createdAt)
      || a.id.localeCompare(b.id)
  }
  return { compare, working }
}
