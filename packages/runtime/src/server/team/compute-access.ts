import { db } from '../platform/db.ts'
import { HttpError } from '../platform/http-error.ts'
import { orgScope } from '../platform/org-scope.ts'

export async function computeBalance() {
  const row = await db.selectFrom('org').select(['compute_granted', 'compute_used']).where('id', '=', orgScope.current()).executeTakeFirstOrThrow()
  if (row.compute_granted === null) throw new HttpError(409, 'This team has no compute credits yet.')
  const granted = Number(row.compute_granted)
  const used = Number(row.compute_used)
  return { object: 'balance' as const, granted, used, left: Math.max(0, granted - used) }
}

export async function usesCloudComputer(agentId: string): Promise<boolean> {
  const row = await db.selectFrom('agent').select('computer_id').where('id', '=', agentId).executeTakeFirst()
  return !row?.computer_id
}

export async function requireComputer(agentId?: string): Promise<void> {
  if (agentId && !await usesCloudComputer(agentId)) return
  if ((await computeBalance()).left === 0) throw new HttpError(402, 'Out of compute credits. See Usage for hosting options.')
}
