import { createContext, useContext } from 'react'
import { toast } from 'sonner'
import { ArrowTurnBackwardIcon, Cancel01Icon, GridViewIcon } from '@hugeicons/core-free-icons'
import { clockOf } from '@openhut/common/routines/schedule.ts'
import { sentAt } from '@openhut/common/threads/days.ts'
import { replyText } from '@openhut/common/threads/reply.ts'
import type { ReplyTo } from '@openhut/common/threads/thread.ts'
import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { artifactPath } from '@/config/paths'
import type { BotMessage } from '@/features/threads/components/messages'
import { isSaved } from '@/features/threads/rows'
import { cn } from '@/lib/utils'

export const Replying = createContext<{ reply?: (message: BotMessage) => void; show: (id?: string) => boolean }>({ show: () => false })

const iconOf = (to: ReplyTo) => to.kind === 'app' ? GridViewIcon : ArrowTurnBackwardIcon

function canPoint({ id, metadata, parts }: BotMessage): boolean {
  const notice = (metadata as { notice?: boolean } | undefined)?.notice
  return isSaved(id) && !notice && parts.some((part) => part.type === 'file' || (part.type === 'text' && !!part.text.trim()))
}

export function useReply(message?: BotMessage) {
  const { reply } = useContext(Replying)
  return reply && message && canPoint(message) ? () => reply(message) : undefined
}

export function ReplyButton({ message, className, timed = true }: { message: BotMessage; className?: string; timed?: boolean }) {
  const reply = useReply(message)
  const text = isSaved(message.id) && replyText(message.parts)
  if (!reply && !text) return null
  return <span className={cn('-my-1 flex opacity-0 transition-opacity group-hover/said:opacity-100 has-focus-visible:opacity-100 group-has-data-going/said:hidden pointer-coarse:hidden', className)}>
    {reply && <Button variant="quiet" size="xs" onClick={reply}><I icon={ArrowTurnBackwardIcon} size={13} />Reply</Button>}
    {text && <CopyButton variant="quiet" size="xs" label="Copy" markdown={message.role === 'assistant'} text={text} />}
    {timed && isSaved(message.id) && <time className="self-center px-1.5 text-xs text-mute">{clockOf(new Date(sentAt(message.id)))}</time>}
  </span>
}

export function Quoted({ to, botId }: { to: ReplyTo; botId: string }) {
  const { show } = useContext(Replying)
  const line = <><I icon={iconOf(to)} size={12} /><span className="truncate">{to.name}{to.kind === 'message' && `: ${to.text}`}</span></>
  const place = 'min-w-0 max-w-[84%] shrink justify-start phone:-my-3 phone:min-h-11 pointer-coarse:-my-3 pointer-coarse:min-h-11'
  if (to.kind === 'app') return <Button variant="quiet" href={artifactPath({ botId, threadId: botId, artifactId: to.id })} title={`Open ${to.name}`} className={place}>{line}</Button>
  return <Button variant="quiet" title="Show the message" onClick={() => { if (!show(to.id)) toast('That message isn’t in this chat anymore.') }} className={place}>{line}</Button>
}

export function ReplyChip({ to, onRemove }: { to: ReplyTo; onRemove: () => void }) {
  const about = to.kind === 'app' ? `About ${to.name}` : `${to.agentId ? 'Goes to' : 'Replying to'} ${to.name}`
  return <div className="flex max-w-full animate-fade items-center gap-1.5 self-start rounded-md bg-soft py-1 pr-1 pl-2 text-caption text-mute">
    <I icon={iconOf(to)} size={13} className="shrink-0" />
    <span className="min-w-0 truncate"><span className="text-ink">{about}</span>{to.kind === 'message' && ` · ${to.text}`}</span>
    <Button variant="ghost" size="icon-sm" className="-my-1 phone:-my-2.5" aria-label={`Remove “${about}”`} title="Remove" onClick={onRemove}><I icon={Cancel01Icon} size={12} /></Button>
  </div>
}
