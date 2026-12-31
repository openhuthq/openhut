import type { Coder } from '@openhut/common/bots/bot.ts'
import type { ChatMessage } from '@openhut/common/threads/thread.ts'
import type { RunNote } from '@openhut/scenario/world.ts'
import type { Note } from '../plugins/coders/adapter.ts'
import { PROGRESS, updated } from '../plugins/coders/run.ts'
import { db } from '../server/platform/db.ts'
import { threadService } from '../server/threads/thread-service.ts'

type Kept = {
  agentId: string; parentId: string; coder: Coder; title: string; status: keyof typeof PROGRESS; session: string; cwd: string
  plan: { text: string; state: string }[]; notes: RunNote[]; startedAt?: Date; finishedAt?: Date | null
}

const noteOf = (old: RunNote): Note | undefined => {
  if (old.type === 'text') return { type: 'text', text: old.text ?? '' }
  if (old.type === 'result') return { type: 'result', id: old.id ?? '', text: old.text ?? '', failed: old.failed === true }
  if (old.type === 'call') return { type: 'call', id: old.id ?? '', call: { tool: old.tool ?? 'tool', label: old.label ?? 'Step', past: old.past ?? old.label ?? 'Step', kind: old.kind ?? 'other', input: old.input } }
  return undefined
}

const begun = (): ChatMessage => ({ id: threadService.newMessageId(), role: 'assistant', parts: [] })

export async function seedRun(run: Kept): Promise<string> {
  const working = run.status === 'working'
  const lead = (await db.selectFrom('agent').select('name').where('id', '=', run.agentId).executeTakeFirst())?.name ?? 'Your bot'
  const threadId = await threadService.openRun({ botId: run.agentId, parentId: run.parentId, title: run.title })
  let reply: ChatMessage | undefined
  for (const old of run.notes) {
    if (old.type === 'said') {
      reply = undefined
      await threadService.save({ threadId, message: { id: threadService.newMessageId(), role: 'user', parts: [{ type: 'text', text: old.text ?? '' }], metadata: { author: lead, asked: { agentId: run.agentId, threadId: run.parentId } } } })
      continue
    }
    const note = noteOf(old)
    if (!note) continue
    reply = updated({ coder: run.coder, message: reply ?? begun(), notes: [note], working })
    await threadService.save({ threadId, message: reply })
  }
  if (working && !reply) {
    reply = updated({ coder: run.coder, message: begun(), notes: [], working })
    await threadService.save({ threadId, message: reply })
  }
  await db.insertInto('delegation').values({ thread_id: threadId, parent_id: run.parentId, lead_id: run.agentId, coder: run.coder, cwd: run.cwd, session: run.session, status: run.status, reply_id: reply?.id ?? null, created_at: run.startedAt ?? new Date(), finished_at: working ? null : run.finishedAt ?? new Date() })
    .onConflict((conflict) => conflict.column('thread_id').doNothing()).execute()
  await db.updateTable('thread').set({ progress_state: PROGRESS[run.status], steps: JSON.stringify(run.plan.map((item) => ({ text: item.text, done: item.state === 'done' }))) }).where('id', '=', threadId).execute()
  return threadId
}
