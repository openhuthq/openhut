import { CODER_LOOK, isCoder } from '../bots/coder.ts'

type Context = { id: string; agentId: string; parentId?: string; messages: { id: string; metadata?: unknown }[] }

// Keep the destination visible even after the placeholder disappears. Older
// servers omit the parent, so the safe link always leads to this bot's chat.
export function destination(thread: Context) {
  if (thread.id === thread.agentId) return { label: 'Main chat' }
  const coder = thread.messages.map(m => (m.metadata as { coder?: unknown } | undefined)?.coder).find(isCoder)
  const parent = thread.parentId && thread.parentId !== thread.id ? thread.parentId : thread.agentId
  const kind = coder ? CODER_LOOK[coder].name : 'Thread'
  return { label: kind, parent, back: parent === thread.agentId ? 'Main chat' : 'Parent thread' }
}

export function threadActivity(thread: { archived: boolean; status: string | null; activeWork?: boolean; waiting?: boolean }) {
  if (thread.archived) return
  if (thread.waiting) return 'Waiting for input'
  if (thread.status === 'stopped') return 'Stopped'
  if (thread.status === 'failed') return 'Couldn’t finish'
  if (thread.activeWork || thread.status === 'working') return 'Working'
}
