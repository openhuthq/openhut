import * as z from 'zod/mini'
import { ChatFile } from '@openhut/common/threads/thread.ts'

const drafts = new Map<string, string>()
const DRAFT = 'openhut.draft.'

function read(key: string): string {
  try { return drafts.get(key) ?? localStorage.getItem(DRAFT + key) ?? '' } catch { return drafts.get(key) ?? '' }
}

function write({ key, text }: { key: string; text: string }) {
  if (text) drafts.set(key, text)
  else drafts.delete(key)
  try { if (text) localStorage.setItem(DRAFT + key, text); else localStorage.removeItem(DRAFT + key) } catch { return }
}

// Empty lines alone aren't a draft: they made a tall empty box with no placeholder.
export function draftOf(threadId: string): string {
  const text = read(threadId)
  return text.trim() && text
}

// The chat may already be open under a window, so its composer reads the draft again. The phone app opens its own chat with it.
export const STARTED = 'openhut:draft'

const starters = new Map<string, string>()

export function startDraft({ threadId, text }: { threadId: string; text: string }) {
  const typed = draftOf(threadId)
  const last = starters.get(threadId) ?? text
  const own = typed.endsWith(last) ? typed.slice(0, typed.length - last.length) : typed && `${typed}\n`
  starters.set(threadId, text)
  write({ key: threadId, text: own + text })
  dispatchEvent(new CustomEvent(STARTED, { detail: { threadId, text } }))
}

export const keepDraft = ({ threadId, text }: { threadId: string; text: string }) => write({ key: threadId, text })

export function filesOf(threadId: string): ChatFile[] {
  try { return z.parse(z.array(ChatFile), JSON.parse(read(`${threadId}:files`))) } catch { return [] }
}

export function keepFiles({ threadId, files }: { threadId: string; files: ChatFile[] }) {
  write({ key: `${threadId}:files`, text: files.length ? JSON.stringify(files) : '' })
}

const Picked = z.object({ kind: z.literal('message'), id: z.string(), name: z.string(), text: z.string(), agentId: z.optional(z.string()) })
export type Picked = z.infer<typeof Picked>

export function pickedOf(threadId: string): Picked | undefined {
  try { return z.parse(Picked, JSON.parse(read(`${threadId}:reply`))) } catch { return undefined }
}

export function keepPicked({ threadId, picked }: { threadId: string; picked?: Picked }) {
  write({ key: `${threadId}:reply`, text: picked ? JSON.stringify(picked) : '' })
}
