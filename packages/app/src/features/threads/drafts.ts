import * as z from 'zod/mini'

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

export const draftOf = ({ threadId, draftKey }: { threadId: string; draftKey: string }): string => read(draftKey) || read(threadId)

export function keepDraft({ threadId, draftKey, text }: { threadId: string; draftKey: string; text: string }) {
  if (draftKey !== threadId && !read(draftKey)) {
    if (text === read(threadId)) return
    write({ key: threadId, text: '' })
  }
  write({ key: draftKey, text })
}

const Picked = z.object({ kind: z.literal('message'), id: z.string(), name: z.string(), text: z.string(), agentId: z.optional(z.string()) })
export type Picked = z.infer<typeof Picked>

export function pickedOf(threadId: string): Picked | undefined {
  try { return z.parse(Picked, JSON.parse(read(`${threadId}:reply`))) } catch { return undefined }
}

export function keepPicked({ threadId, picked }: { threadId: string; picked?: Picked }) {
  write({ key: `${threadId}:reply`, text: picked ? JSON.stringify(picked) : '' })
}
