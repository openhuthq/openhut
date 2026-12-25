import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import * as z from 'zod/mini'
import { Clock01Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { askerOf, senderOf, type Delivery } from '@/features/threads/rows'
import { useMe, usePeople } from '@/db/people'
import { personName } from '@/lib/format'
import { Face } from '@/components/bot-face'
import { Tooltip } from '@/components/ui/tooltip'
import { PersonFace } from '@/components/person-face'
import { useBots } from '@/db/bots'
import { Addressed, withMentions } from '@/features/threads/members'
import { filesNamedIn, mediaTypeOf, RASTER } from '@/features/threads/files'
import { cn } from '@/lib/utils'
import { Md } from '@/components/markdown'
import { SeenBy } from '@/features/threads/components/live'
import { CallText } from '@/features/threads/components/webhook-message'
import { callOf } from '@/lib/webhook-call'
import { SourceLine } from '@/features/threads/components/message-source'
import { SourceMessage } from '@/features/threads/components/message-thread'
import { messageSource } from '@/features/threads/message-source'
import { CallCardMessage } from '@/components/call-card'
import { SentFile, nameOf } from '@/features/threads/components/chat-files'
import { type BotMessage, USER_EXTENSIONS, USER_PARTS, CopyMenu, textOf } from '@/features/threads/components/messages'

export function UserMessage({ message, seen, delivery, entering, onSendNow }: { message: BotMessage; seen?: string; delivery?: Delivery; entering: boolean; onSendNow?: () => void }) {
  const sourced = useContext(SourceMessage)
  const source = !sourced && messageSource(message.metadata)
  const [rising] = useState(entering)
  const text = textOf(message)
  const mentioned = filesNamedIn(text).map((path) => ({ url: path, filename: nameOf(path), mediaType: mediaTypeOf(path) }))
  const files = [...message.parts.flatMap((part) => part.type === 'file' ? [part] : []), ...mentioned]
  const call = callOf(message.metadata)
  const bots = useBots().data ?? []
  const body = call ? <CallText label={call.label} text={text} /> : <Md text={withMentions({ text, bots, mentions: z.safeParse(Addressed, message.metadata).data?.mentions })} className="said [&>:last-child]:mb-0!" extensions={USER_EXTENSIONS} components={USER_PARTS} />
  const user = useMe().data?.user
  const me = user?.email
  const people = usePeople().data
  const author = senderOf({ message, people: [...user ? [user] : [], ...people ?? []] })
  const named = (email: string) => people?.find((person) => person.email === email)?.name || personName(email)
  const steerer = bots.find((each) => each.id === askerOf(message))
  // A bot's brief to a coder is the bot's message, even when you own the bot.
  const other = steerer ? author ?? steerer.id : author && me && author !== me ? author : undefined
  if (other && call?.card) return <div className="flex flex-col items-end gap-1.5"><span className="text-caption text-mute">{named(other)}</span><CallCardMessage call={call} card={call.card} name={other} text={text} /></div>
  const sent = (list: typeof files) => list.map((file) => <SentFile key={file.url} name={file.filename ?? nameOf(file.url)} path={file.url} mediaType={file.mediaType} />)
  const images = files.filter((file) => RASTER.includes(file.mediaType))
  const docs = files.filter((file) => !RASTER.includes(file.mediaType))
  const sentFiles = files.length > 0 && <div className={cn('flex max-w-[78%] flex-col gap-1.5', other || sourced || source ? 'items-start' : 'items-end')}>
    {images.length > 0 && <div className={cn('flex flex-wrap gap-1.5', !other && !sourced && !source && 'justify-end', images.length > 1 && '[&_.thumb]:h-40')}>{sent(images)}</div>}
    {sent(docs)}
  </div>
  const plain = text && <CopyMenu text={text}><div className="min-w-0 max-w-full text-base text-ink [overflow-wrap:anywhere]"><Folded>{body}</Folded></div></CopyMenu>
  if (sourced || source) return <div className="flex min-w-0 flex-col gap-1">
    {source && <SourceLine source={source} />}
    {other && <span className="text-caption font-medium">{named(other)}</span>}
    {sentFiles}
    {plain}
  </div>
  if (other) return <div className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-2.5">
    <Tooltip label={steerer?.name ?? named(other)} side="bottom"><span className="-mt-1 shrink-0">{steerer ? <Face bot={steerer} size={28} label={steerer.name} /> : <PersonFace name={named(other)} email={other} size={28} title="" />}</span></Tooltip>
    <div className="flex min-w-0 flex-col items-start gap-1">
      <b className="text-caption leading-snug font-medium">{steerer?.name ?? named(other)}</b>
      {sentFiles}
      {plain}
      {delivery ? <DeliveryLine state={delivery} onSteer={onSendNow} seen={seen} /> : seen && <SeenBy threadId={seen} />}
    </div>
  </div>
  return <div data-moves={rising || undefined} className={cn('flex min-w-0 flex-col items-end gap-1.5', rising && 'animate-bubble')}>
    {sentFiles}
    {text && <CopyMenu text={text}><div className="max-w-[min(520px,78%)] origin-bottom-right rounded-xl rounded-br-[4px] bg-primary px-3 py-1.5 text-base/[22px] text-primary-foreground [overflow-wrap:anywhere] transition-[scale,box-shadow] data-popup-open:scale-[1.03] data-popup-open:shadow-menu pointer-coarse:select-none dark:bg-[color-mix(in_oklch,var(--ink)_13%,var(--canvas))] dark:text-ink"><Folded>{body}</Folded></div></CopyMenu>}
    {delivery ? <DeliveryLine state={delivery} onSteer={onSendNow} seen={seen} /> : seen && <SeenBy threadId={seen} />}
  </div>
}

const DELIVERY = { queued: 'Queued · Waiting to be read', steering: 'Steer · Waiting to be read', waiting: 'Waiting to be read', steered: 'Steered · Read', read: 'Read' }

function DeliveryLine({ state, onSteer, seen }: { state: Delivery; onSteer?: () => void; seen?: string }) {
  const read = state === 'read' || state === 'steered'
  return <div className="flex h-6 max-w-full items-center gap-2 text-xs text-mute">
    <span role="status" className="flex min-w-0 items-center gap-1">
      {!read && <I icon={Clock01Icon} size={12} />}
      <span className="truncate">{DELIVERY[state]}</span>
    </span>
    {state === 'queued' && onSteer && <Button variant="quiet" size="xs" title="Stop the current reply and answer queued messages now" onClick={onSteer}>Steer now</Button>}
    {seen && <SeenBy threadId={seen} />}
  </div>
}

const FOLD_PX = 264

const FOLD_OVER_PX = 400

function Folded({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    setLong(el.scrollHeight > FOLD_OVER_PX)
    const watch = new ResizeObserver(() => setLong(el.scrollHeight > FOLD_OVER_PX))
    watch.observe(el.firstElementChild ?? el)
    return () => watch.disconnect()
  }, [])
  const folded = long && !open
  return <>
    <div ref={box} style={folded ? { maxHeight: FOLD_PX } : undefined} className={cn(folded && 'overflow-hidden [mask-image:linear-gradient(to_bottom,black_60%,transparent)]')}><div>{children}</div></div>
    {long && <Button variant="link" onClick={() => setOpen(!open)} className="mt-1 mb-0.5 text-inherit opacity-80 hover:opacity-100">{open ? 'Show less' : 'Show more'}</Button>}
  </>
}
