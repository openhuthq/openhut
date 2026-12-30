import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { CornerDownLeftIcon, ArchiveIcon, Attachment01Icon, Cancel01Icon, Mic01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { ReplyTo } from '@openhut/common/threads/thread.ts'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Feedback } from '@/components/feedback'
import { Tooltip } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { I } from '@/components/ui/icon'
import { botState } from '@/components/status-badge'
import { afterPageChange } from '@/components/push-list'
import { TOUCH, useMedia } from '@/lib/media'
import { sizeOf } from '@/lib/format'
import { easeHeight, useEasedHeight } from '@/lib/motion'
import { overlayOpen } from '@/lib/overlay'
import { cn } from '@/lib/utils'
import { useTyping } from '@/db/presence'
import { PresenceFaces, TypingNow } from '@/features/threads/components/live'
import { FileChip, FileTile, type Attachments } from '@/features/threads/components/file-drop'
import { ReplyChip } from '@/features/threads/components/reply'
import { useMentions } from '@/features/threads/components/mention-picker'
import { MentionLayer } from '@/features/threads/components/mention-layer'
import { filesIn } from '@/features/threads/files'
import { plainText } from '@/features/threads/members'
import { draftOf, keepDraft, STARTED } from '@/lib/drafts'
import type { From } from '@/features/threads/outgoing'
import { clearSent, pressHolds, type Role } from '@/lib/taps'
import { useDictation } from '@/lib/dictation'
import { insertAt, isDictateKey, useDictate } from '@/features/threads/dictation'
import type { Problem } from '@/features/threads/voice'
import { Hint } from '@/components/rows'

const DOCK = 'composer-dock shrink-0 px-8 pb-5 @max-md:px-4 phone:px-3 phone:pb-2'
const BOX = 'relative mx-auto flex max-w-[840px] flex-col justify-end gap-2 rounded-[10px] border border-mid focus-within:border-ink/24 bg-card px-3 pt-3 pb-2.5 transition-[border-color] dark:bg-[color-mix(in_oklch,var(--ink)_4.5%,transparent)] phone:pt-2 phone:pb-2'

const A_LINE_PX = 40
const TYPED_IN = 'input, textarea, select, [contenteditable]'

const logOf = (el: HTMLElement | null) => el?.closest('[data-thread-view]')?.querySelector<HTMLElement>('[aria-live]')

const detailOf = ({ size }: { size: number }) => size ? sizeOf(size) : undefined

export function ComposerSkeleton() {
  return <div className={DOCK}><div className={cn(BOX, 'h-[114.5px]')} /></div>
}

export function Composer({ covered = false, bot, threadId, busy, quiet, attachments, archive, placeholder, members = [], replyTo, onDropReply, onSend, onStop }: { replyTo?: ReplyTo; onDropReply: () => void; covered?: boolean; bot: Bot; threadId: string; busy: boolean; quiet: boolean; attachments: Attachments; archive?: ReactNode; placeholder?: string; members?: string[]; onSend: (sent: { text: string; people: string[]; from: From }) => void; onStop: () => void }) {
  const touch = useMedia(TOUCH)
  const [empty, setEmpty] = useState(true)
  const picker = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const pressed = useRef<Role | undefined>(undefined)
  const changed = useRef(0)
  const started = useRef(false)
  useEffect(() => { changed.current = Date.now() }, [busy, empty]) // Stop and Send share one spot, so a press right after it turns is ignored.
  useEffect(() => {
    const show = () => {
      const kept = draftOf(threadId)
      if (!box.current || box.current.value === kept) return
      box.current.value = kept
      setEmpty(!kept.trim())
      grow(box.current)
      box.current.dispatchEvent(new Event('input'))
    }
    show()
    const save = () => { if (box.current) keepDraft({ threadId, text: box.current.value }) }
    const start = () => {
      started.current = true
      show()
      if (!touch) box.current?.focus()
    }
    addEventListener(STARTED, start)
    addEventListener('pagehide', save)
    return () => { removeEventListener(STARTED, start); removeEventListener('pagehide', save); save() }
  }, [threadId, touch])
  useEffect(() => {
    if (covered || touch) return
    return afterPageChange(() => {
      if (started.current || document.activeElement === document.body) box.current?.focus({ preventScroll: true })
      started.current = false
    })
  }, [covered, touch])
  // Focus moves before the key acts, so the first letter lands in the box too.
  useEffect(() => {
    if (covered || touch) return
    const type = (event: globalThis.KeyboardEvent) => {
      if (event.key.length !== 1 || event.key === ' ' || event.metaKey || event.ctrlKey || event.defaultPrevented) return
      if (event.target === document.body && !overlayOpen()) box.current?.focus({ preventScroll: true })
    }
    addEventListener('keydown', type)
    return () => removeEventListener('keydown', type)
  }, [covered, touch])
  const picked = replyTo?.kind === 'message' ? replyTo.id : undefined
  const focused = useRef(picked)
  useEffect(() => {
    if (picked && picked !== focused.current) box.current?.focus()
    focused.current = picked
  }, [picked])
  const state = botState(bot)
  const ready = !BLOCKED.includes(state)
  const nothing = empty && !attachments.items.length
  const failed = attachments.failed.length > 0
  const [waits, setWaits] = useState<From>()
  const typing = useTyping(threadId)
  useLayoutEffect(() => { if (covered) typing.stop() }, [covered, typing.stop])
  const dictation = useDictation().on
  const typed = useRef(false)
  const voice = useDictate({ covered, threadId, onText: (text) => {
    const current = box.current
    if (covered || !current || current.closest('[data-thread-view]')?.closest('[inert]')) return
    if (touch && !typed.current) {
      insertAt({ box: current, text })
      return sendDraft({ box: current, from: 'dictated' })
    }
    current.focus()
    insertAt({ box: current, text })
  } })
  const listening = voice.phase !== 'idle'
  const shape = `${attachments.items.length > attachments.failed.length} ${replyTo?.id ?? ''}`
  const form = useEasedHeight<HTMLFormElement>(shape)
  const place = useRef({ shape, top: 0 })
  if (place.current.shape !== shape) place.current = { shape, top: logOf(form.current)?.scrollTop ?? 0 }
  useLayoutEffect(() => {
    const log = logOf(form.current)
    if (log && place.current.top) log.scrollTop = place.current.top
  }, [shape])
  const opening = voice.phase === 'opening'
  const transcribing = voice.phase === 'transcribing'
  const recording = voice.phase === 'recording'
  const waveform = opening || recording
  const textBox = 'text-start [unicode-bidi:plaintext] px-1.5 py-0.5 text-sm pointer-coarse:text-[16px]'
  const grow = (box: HTMLTextAreaElement) => {
    const held = box.form
    const from = held?.offsetHeight ?? 0
    const log = logOf(box)
    const top = log?.scrollTop ?? 0
    if (held) held.style.height = `${from}px`
    box.style.height = 'auto'
    box.style.height = `${Math.min(box.scrollHeight, 240)}px`
    if (!held) return
    held.style.height = ''
    if (Math.abs(held.offsetHeight - from) > A_LINE_PX) easeHeight({ el: held, from })
    if (log) log.scrollTop = top
  }
  const mentions = useMentions({ members: members.length ? members : [bot.id], onPicked: (box) => { setEmpty(false); grow(box) } })
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const box = event.currentTarget.elements.namedItem('text')
    if (box instanceof HTMLTextAreaElement) sendDraft({ box, from: 'typed' })
  }
  function sendDraft({ box, from }: { box: HTMLTextAreaElement; from: From }) {
    if (covered || !ready || failed) return
    if (!box.value.trim() && !attachments.items.length) return
    setWaits(attachments.uploading ? from : undefined)
    if (attachments.uploading) return
    onSend({ text: plainText(box.value), people: mentions.tagged(box.value), from })
    clearSent(box)
  }
  useEffect(() => {
    if (!waits || (attachments.uploading && !failed)) return
    if (box.current && !failed) sendDraft({ box: box.current, from: waits })
    else setWaits(undefined)
  }, [attachments.uploading, failed])
  const enter = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (dictation && isDictateKey(event)) { event.preventDefault(); return voice.toggle() }
    if (mentions.keys(event)) return
    if (touch || event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.currentTarget.form?.requestSubmit()
  }
  const paste = useEffectEvent((event: ClipboardEvent) => {
    const current = box.current
    const inBox = event.target === current
    if (!current || !event.clipboardData || event.defaultPrevented || !ready) return
    const elsewhere = document.activeElement !== document.body && !current.closest('[data-thread-view]')?.contains(document.activeElement)
    if (!inBox && (covered || elsewhere || overlayOpen() || current.closest('[inert]') || (event.target instanceof Element && event.target.closest(TYPED_IN)))) return
    const pasted = filesIn(event.clipboardData)
    const text = event.clipboardData.getData('text/plain')
    const files = pasted.files.length > 0 || pasted.folders.length > 0
    if (inBox ? !files : !files && !text) return
    event.preventDefault()
    if (!inBox) current.focus()
    if (files) attachments.add(pasted)
    else insertAt({ box: current, text })
  })
  useEffect(() => {
    addEventListener('paste', paste)
    return () => removeEventListener('paste', paste)
  }, [])
  const focusBox = (event: MouseEvent<HTMLFormElement>) => {
    if (event.target instanceof Element && event.target.closest(`button, a, img, ${TYPED_IN}`)) return
    event.preventDefault()
    box.current?.focus()
  }
  return <div className={DOCK}>
    {(attachments.problem || attachments.failed.length > 0) && <div className="mx-auto mb-2 max-h-[20dvh] max-w-[840px] overflow-y-auto px-2">
      <Feedback error message={[attachments.problem, attachments.failed.length && (attachments.failed.length > 1 ? 'Some files didn’t upload. Retry or remove them.' : 'A file didn’t upload. Retry or remove it.')].filter(Boolean).join(' ')} />
      {attachments.failed.map((item) => <div key={item.key} className="flex items-center gap-2 text-sm">
        <span className="min-w-0 flex-1 wrap-anywhere">{item.name}<span className="text-mute"> · {item.failure?.reason}</span></span>
        <Button variant="link" size="sm" aria-label={`Retry ${item.name}`} onClick={() => attachments.retry(item.key)}>Retry</Button>
        <Button variant="ghost" size="sm" aria-label={`Remove ${item.name}`} onClick={() => attachments.remove(item.key)}>Remove</Button>
      </div>)}
    </div>}
    {(!ready || state === 'not_answering') && !busy && !quiet && <NotReady bot={bot} />}
    <form ref={form} className={BOX} onSubmit={submit} onMouseDown={focusBox}>
      {mentions.picker}
      <TypingNow threadId={threadId} />
      {replyTo && <ReplyChip to={replyTo} onRemove={() => { onDropReply(); box.current?.focus() }} />}
      {attachments.items.length > attachments.failed.length && <div className="-mx-1 flex items-end gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">{attachments.items.filter((item) => !item.failure).map((each) => each.thumb
        ? <FileTile key={each.key} name={each.name} thumb={each.thumb} detail={each.file && detailOf(each.file)} busy={!each.file} onRemove={() => attachments.remove(each.key)} />
        : <FileChip key={each.key} name={each.name} image={each.image} detail={each.file ? detailOf(each.file) : 'Uploading…'} busy={!each.file} className="w-[220px] shrink-0" onRemove={() => attachments.remove(each.key)} />)}</div>}
      <Input ref={picker} type="file" multiple hidden onChange={(event) => { attachments.add({ files: Array.from(event.currentTarget.files ?? []) }); event.currentTarget.value = '' }} />
      <div className={cn('relative flex', waveform && 'invisible')}>
      {opening ? <span role="status" aria-label="Starting microphone" className="visible absolute inset-x-1.5 top-0.5 truncate text-sm/6 text-mute">Starting mic…</span>
        : waveform && <Listening levels={voice.levels} started={voice.started} />}
      <MentionLayer box={box} className={textBox} />
      <Textarea ref={box} variant="composer" name="text" rows={touch ? 1 : 2} aria-label="Message" placeholder={ready && placeholder ? placeholder : placeholderOf(bot)} disabled={!ready} autoFocus={!touch && !covered}
          className={cn(textBox, 'relative min-h-[48px] phone:min-h-0 w-full placeholder:truncate text-ellipsis text-transparent caret-ink selection:bg-ink/20 selection:text-transparent [scrollbar-gutter:stable]')} onKeyDown={enter} onBlur={(event) => { keepDraft({ threadId, text: event.currentTarget.value }); typing.stop(); mentions.close() }} onClick={(event) => mentions.watch(event.currentTarget)}
          onInput={(event) => { if (covered || !event.nativeEvent.bubbles) return; const box = event.currentTarget; keepDraft({ threadId, text: box.value }); setWaits(undefined); setEmpty(!box.value.trim()); if (box.value.trim()) typing.ping(); else typing.stop(); grow(box); mentions.watch(box) }} />
      </div>
      <div className="flex items-center gap-1">
        <Button size="icon" variant="ghost" aria-label="Attach files" title="Attach files" disabled={!ready} onClick={() => picker.current?.click()}><I icon={Attachment01Icon} size={16} /></Button>
        {archive}
        <span className="ml-auto flex items-center gap-2"><PresenceFaces bot={bot} threadId={threadId} members={members} />
          {waveform && <Tooltip label="Cancel (Esc)"><Button size="icon" variant="ghost" aria-label="Cancel recording" onClick={voice.cancel}><I icon={Cancel01Icon} size={16} /></Button></Tooltip>}
          {dictation && !listening && <Tooltip label="Dictate ⌥Space"><Button size="icon" variant="ghost" aria-label="Dictate" disabled={!ready} onPointerDown={() => { typed.current = document.activeElement === box.current }} onClick={() => void voice.start()}><I icon={Mic01Icon} size={16} /></Button></Tooltip>}
          {transcribing ? <span className="shimmer text-caption" role="status">Transcribing…</span>
          : listening ? <Button size="icon" disabled={opening} aria-label="Done" onClick={() => voice.finish()}><I icon={Tick02Icon} className="text-primary-foreground" /></Button>
          : <>{waits && <span className="shimmer text-caption" role="status">Sends after the upload</span>}
            {busy && <Tooltip label="Stop"><Button variant="destructive" size="icon-tight" aria-label="Stop" onMouseDown={(event) => event.preventDefault()} onPointerDown={() => { pressed.current = 'stop' }} onClick={() => { if (!pressHolds({ pressed: pressed.current, role: 'stop', changedAt: changed.current, now: Date.now() })) return; onStop() }}><span className="size-3 rounded-[3px] bg-current" /></Button></Tooltip>}
            {!(busy && nothing) && <span className="inline-flex" title={failed ? 'Retry or remove the file that didn’t upload' : attachments.uploading ? 'Sends after the upload' : busy ? `Send now. ${bot.name} reads it next` : 'Send (Enter). Shift+Enter for a new line'}><Button type="submit" size="icon-tight" onMouseDown={(event) => event.preventDefault()} aria-label="Send" disabled={!ready || nothing || failed || !!waits}><I icon={CornerDownLeftIcon} className="text-primary-foreground" /></Button></span>}</>}</span>
      </div>
    </form>
    {voice.problem && <VoiceProblem problem={voice.problem} onRetry={voice.canRetry ? voice.retry : undefined} />}
  </div>
}

function Listening({ levels, started }: { levels: number[]; started: number }) {
  const seconds = Math.max(0, Math.floor((Date.now() - started) / 1000))
  return <div className="visible absolute inset-x-0 top-0.5 flex h-[25px] items-center gap-2.5 px-1.5" role="status" aria-label="Recording">
    <span className="size-2 shrink-0 animate-blink rounded-full bg-fail" />
    <span aria-hidden className="flex h-[22px] min-w-0 flex-1 items-center justify-end gap-0.5 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_12%,black_96%,transparent)]">{levels.map((level, index) => <i key={index} className="h-[clamp(3px,calc(3px+var(--i)*40px),22px)] w-[2px] shrink-0 rounded-full bg-ink/75" style={{ '--i': level } as CSSProperties} />)}</span>
    <span className="font-mono text-xs text-body tabular-nums">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
  </div>
}

const PROBLEMS: Record<Problem, ReactNode> = {
  'insecure': 'Browsers only allow the microphone on an https address. An admin can set one in Settings › Admin.',
  'blocked': 'Microphone blocked. Allow it in the browser’s site settings.',
  'no-mic': 'No microphone found. Plug one in and try again.',
  'no-key': <>Dictation is off. An admin can turn it on in <a href="/settings/voice">Settings › Voice</a>.</>,
  'no-credits': <>Your dictation provider is out of credits. Add some, or pick another in <a href="/settings/voice">Settings › Voice</a>.</>,
  'rejected-key': <>Your dictation provider isn’t connected. An admin can fix it in <a href="/settings/models">Settings › AI Providers</a>.</>,
  'rate-limit': 'Too many recordings at once. Your recording was kept.',
  'failed': 'Couldn’t transcribe. Your recording was kept.',
  'empty': 'No words heard. Try again closer to the mic.',
}

function VoiceProblem({ problem, onRetry }: { problem: Problem; onRetry?: () => void }) {
  return <Hint className="mx-auto mt-2 flex max-w-[840px] items-center gap-1.5 px-1 text-fail [&_a]:text-fail [&_a]:underline" role="alert">
    <span className="size-1.5 shrink-0 rounded-full bg-fail" />
    <span>{PROBLEMS[problem]}</span>
    {onRetry && <Button variant="link" className="text-inherit underline" onClick={onRetry}>Try again</Button>}
  </Hint>
}

const BLOCKED: string[] = ['no_seat', 'setup_failed']

function placeholderOf(bot: Bot) {
  const state = botState(bot)
  if (!BLOCKED.includes(state)) return `Message ${bot.name}`
  return `${bot.name} isn’t ready yet`
}

function NotReady({ bot }: { bot: Bot }) {
  const state = botState(bot)
  const reason = {
    starting: 'It\'s still waking up. You can type as soon as it answers.',
    no_seat: 'Its model isn\'t connected.',
    setup_failed: bot.healthDetail,
    not_answering: 'It restarts on its own.',
    asleep: '',
    missing: 'It comes back by itself within 30 seconds.',
    running: '',
  }[state]
  return <Alert variant="warning" className="mx-auto mb-2 max-w-[720px]" role="status" title={bot.healthDetail || undefined}><AlertDescription><b>{bot.name} isn’t ready.</b> {reason} {state === 'no_seat' && <a href="/settings/models">Open Settings › AI Providers</a>}</AlertDescription></Alert>
}

export function ArchiveChat({ disabled, onArchive }: { disabled: boolean; onArchive: () => void }) {
  // Permission and history can mount the button under a stationary mouse.
  const [hover, setHover] = useState(false)
  return <Tooltip label="Archive chat" hover={hover && !disabled}>
    <Button type="button" size="icon" variant="ghost" aria-label="Archive chat" disabled={disabled} onClick={onArchive}
      className={hover ? undefined : 'hover:bg-transparent hover:text-mute'}
      onMouseMove={event => { if (event.movementX || event.movementY) setHover(true) }}
      onMouseLeave={() => setHover(false)}>
      <I icon={ArchiveIcon} size={16} />
    </Button>
  </Tooltip>
}
