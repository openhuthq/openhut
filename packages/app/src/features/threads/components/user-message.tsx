import { useContext, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import * as z from 'zod/mini'
import type { ReplyTo } from '@openhut/common/threads/thread.ts'
import { Button } from '@/components/ui/button'
import { askerOf, senderOf } from '@/features/threads/rows'
import { useMe, usePeople } from '@/db/people'
import { personName } from '@/lib/format'
import { easeHeight } from '@/lib/motion'
import { Face } from '@/components/bot-face'
import { PersonFace } from '@/components/person-face'
import { sentAt } from '@openhut/common/threads/days.ts'
import { withFences } from '@openhut/common/threads/fences.ts'
import { addressedText } from '@openhut/common/threads/reply.ts'
import { useBots } from '@/db/bots'
import { Addressed, withMentions } from '@/features/threads/members'
import { filesNamedIn, mediaTypeOf, RASTER } from '@/features/threads/files'
import { cn } from '@/lib/utils'
import { Md } from '@/components/markdown'
import { SeenBy } from '@/features/threads/components/live'
import { PauseFollow } from '@/features/threads/components/work'
import { Quoted, ReplyButton } from '@/features/threads/components/reply'
import { CallText } from '@/features/threads/components/webhook-message'
import { callOf } from '@/lib/webhook-call'
import { SourceLine } from '@/features/threads/components/message-source'
import { messageSource } from '@/features/threads/message-source'
import { CallCardMessage } from '@/components/call-card'
import { SentFile, nameOf } from '@/features/threads/components/chat-files'
import { ChatFiles, type BotMessage, USER_EXTENSIONS, USER_PARTS, CopyMenu, textOf } from '@/features/threads/components/messages'

export function UserMessage({ message, seen, later, entering }: { message: BotMessage; seen?: string; later?: string; entering: boolean }) {
  const source = messageSource(message.metadata)
  const [rising] = useState(entering)
  const { agentId, threadId } = useContext(ChatFiles)
  const raw = textOf(message)
  const text = agentId === threadId ? addressedText(raw, agentId, message.metadata) : raw
  const mentioned = filesNamedIn(text).map((path) => ({ url: path, filename: nameOf(path), mediaType: mediaTypeOf(path) }))
  const files = [...message.parts.flatMap((part) => part.type === 'file' ? [part] : []), ...mentioned]
  const call = callOf(message.metadata)
  const bots = useBots().data ?? []
  const user = useMe().data?.user
  const me = user?.email
  const people = usePeople().data
  const author = senderOf({ message, people: [...user ? [user] : [], ...people ?? []] })
  const named = (email: string) => people?.find((person) => person.email === email)?.name || personName(email)
  const steerer = bots.find((each) => each.id === askerOf(message))
  const body = call ? <CallText label={call.label} text={text} /> : <Md text={withMentions({ text: source || steerer ? text : withFences(text), bots, mentions: z.safeParse(Addressed, message.metadata).data?.mentions })} className="said" extensions={USER_EXTENSIONS} components={USER_PARTS} />
  // A bot's brief to a coder is the bot's message, even when you own the bot.
  const other = steerer ? author ?? steerer.id : author && me && author !== me ? author : undefined
  const replyTo = (message.metadata as { replyTo?: ReplyTo } | undefined)?.replyTo
  const quoted = replyTo && <Quoted to={replyTo} botId={agentId} />
  const name = steerer?.name || (other && named(other))
  const signature = <div className="flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 text-caption text-mute empty:hidden">
    {name && <span className="flex min-h-5 min-w-0 items-center gap-1.5"><span aria-hidden>{steerer ? <Face bot={steerer} size={18} /> : <PersonFace email={other!} name={name} size={18} title="" />}</span><span className="truncate">{name}</span></span>}
    {later && <span role="status">{later}</span>}
    {seen && <SeenBy threadId={seen} />}
    {name && <ReplyButton message={message} />}
  </div>
  if (other && call?.card) return <div className="flex flex-col items-start gap-1.5">{signature}<CallCardMessage call={call} card={call.card} name={other} text={text} /></div>
  const sent = (list: typeof files) => list.map((file) => <SentFile key={file.url} name={file.filename ?? nameOf(file.url)} path={file.url} mediaType={file.mediaType} />)
  const images = files.filter((file) => RASTER.includes(file.mediaType))
  const docs = files.filter((file) => !RASTER.includes(file.mediaType))
  const left = !!source || !!other
  const shownFiles = files.length > 0 && <div className={cn('flex max-w-[84%] flex-col gap-1.5', left ? 'items-start' : 'items-end')}>
    {images.length > 0 && <div className={cn('flex flex-wrap gap-1.5', !left && 'justify-end', images.length > 1 && '[&_.thumb]:h-40')}>{sent(images)}</div>}
    {sent(docs)}
  </div>
  const sentFiles = shownFiles && !text ? <CopyMenu text="" message={message}>{shownFiles}</CopyMenu> : shownFiles
  const plain = text && <CopyMenu text={raw} message={message}><div className="min-w-0 max-w-full text-sm text-ink [overflow-wrap:anywhere]"><Folded>{body}</Folded></div></CopyMenu>
  if (source) return <div className="flex w-full min-w-0 flex-col gap-1">
    <div className="flex min-w-0 items-center gap-2"><SourceLine source={source} at={sentAt(message.id)} title={raw} /><ReplyButton message={message} timed={false} /></div>
    <div className="ml-[13px] flex min-w-0 flex-col gap-1 border-l-2 border-mid pl-[21px]">
      {other && <span className="text-caption font-medium">{named(other)}</span>}
      {quoted}
      {sentFiles}
      {plain}
    </div>
  </div>
  return <div data-moves={rising || undefined} className={cn('relative flex min-w-0 flex-col gap-1.5', other ? 'items-start' : 'items-end', rising && 'animate-bubble')}>
    {other && signature}
    {quoted}
    {sentFiles}
    {text && <CopyMenu text={raw} message={message}><div className={cn('max-w-[84%] rounded-xl px-4 py-2.5 text-sm [overflow-wrap:anywhere] transition-[scale,box-shadow] data-popup-open:scale-[1.03] data-popup-open:shadow-menu pointer-coarse:select-none', other ? 'origin-bottom-left bg-soft text-ink data-popup-open:bg-raised' : 'origin-bottom-right rounded-br-[4px] bg-bubble text-primary-foreground')}><Folded>{body}</Folded></div></CopyMenu>}
    {!other && <><span className="sr-only">You</span>{signature}<ReplyButton message={message} className="absolute top-full right-0" /></>}
  </div>
}

const FOLD_PX = 264

const FOLD_OVER_PX = 400

function Folded({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const pause = useContext(PauseFollow)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    setLong(el.scrollHeight > FOLD_OVER_PX)
    const watch = new ResizeObserver(() => setLong(el.scrollHeight > FOLD_OVER_PX))
    watch.observe(el.firstElementChild ?? el)
    return () => watch.disconnect()
  }, [])
  const folded = long && !open
  const toggle = ({ currentTarget: button }: MouseEvent<HTMLButtonElement>) => {
    const from = box.current?.offsetHeight ?? 0
    const top = button.getBoundingClientRect().top
    pause?.(!open)
    flushSync(() => setOpen(!open))
    if (!open) return box.current && easeHeight({ el: box.current, from })
    // Folding takes away what is above the button, so keep the button under the pointer.
    const log = button.closest('[aria-live]')
    if (log) log.scrollTop += button.getBoundingClientRect().top - top
  }
  return <>
    <div ref={box} style={folded ? { maxHeight: FOLD_PX } : undefined} className={cn(folded && 'overflow-hidden [mask-image:linear-gradient(to_bottom,black_60%,transparent)]')}><div>{children}</div></div>
    {long && <Button variant="link" onClick={toggle} className="mt-1 mb-0.5 text-inherit opacity-80 hover:opacity-100">{open ? 'Show less' : 'Show more'}</Button>}
  </>
}
