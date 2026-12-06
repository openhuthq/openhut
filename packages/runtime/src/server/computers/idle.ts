import { db } from '../platform/db.ts'
import { liveService } from '../platform/live-service.ts'
import { turns } from '../threads/turns.ts'

export const INPUT_MS = 15 * 60_000

export type Idle = { object: 'idle'; idle: boolean; nextRoutineAt: string | null }

export async function idle({ now = Date.now() }: { now?: number } = {}): Promise<Idle> {
  const [awake, next] = await Promise.all([
    db.selectFrom('agent').select('id').where('awake', '=', true).executeTakeFirst(),
    db.selectFrom('inbox_source').select('next_run_at').where('kind', '=', 'schedule').where('next_run_at', 'is not', null).orderBy('next_run_at').executeTakeFirst(),
  ])
  const quiet = !turns.any() && !awake && !liveService.inputSince(now - INPUT_MS)
  return { object: 'idle', idle: quiet, nextRoutineAt: next?.next_run_at ? new Date(next.next_run_at).toISOString() : null }
}
