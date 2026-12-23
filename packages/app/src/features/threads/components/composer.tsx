import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { takeComposerFocus } from '@/lib/layout'
import { CornerDownLeftIcon, Attachment01Icon, Cancel01Icon, EraserIcon, Mic01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Feedback } from '@/components/feedback'
import { Tooltip } from '@/components/ui/tooltip'
import { ConfirmDialog } from '@/components/confirm-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { I } from '@/components/ui/icon'
import { botState } from '@/components/status-badge'
import { useClearChat } from '@/db/threads'
import { TOUCH, useMedia } from '@/lib/media'
import { sizeOf } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useTyping } from '@/db/presence'
import { PresenceFaces, TypingNow } from '@/features/threads/components/live'
import { FileChip, FileTile, type Attachments } from '@/features/threads/components/file-drop'
import { useMentions } from '@/features/threads/components/mention-picker'
import { MentionLayer } from '@/features/threads/components/mention-layer'
import { plainText } from '@/features/threads/members'
import { clearSent, pressHolds, type Role } from '@/lib/taps'
import { useDictation } from '@/lib/dictation'
import { insertAt, isDictateKey, useDictate } from '@/features/threads/dictation'
import type { Problem } from '@/features/threads/voice'
import { Hint } from '@/components/rows'

const DOCK = 'composer-dock shrink-0 px-8 pb-5 phone:px-3 phone:pb-2'
const BOX = 'relative mx-auto flex max-w-[840px] flex-col gap-2 rounded-[10px] border border-mid focus-within:border-ink/24 bg-card px-3 pt-3 pb-2.5 transition-[border-color] dark:bg-[color-mix(in_oklch,var(--ink)_4.5%,transparent)] phone:pt-2 phone:pb-2'

export function ComposerSkeleton() {
  return <div className={DOCK}><div className={cn(BOX, 'h-[114.5px]')} /></div>
}

export function Composer({ covered = false, bot, threadId, draftKey = threadId, busy, quiet, attachments, clear, placeholder, members = [], onSend, onStop }: { covered?: boolean; bot: Bot; threadId: string; draftKey?: string; busy: boolean; quiet: boolean; attachments: Attachments; clear?: ReactNode; placeholder?: string; members?: string[]; onSend: (text: string, people: string[], typed: string) => void; onStop: () => void }) {
  const touch = useMedia(TOUCH)
  const [empty, setEmpty] = useState(true)
  const picker = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const pressed = useRef<Role | undefined>(undefined)
  const changed = useRef(0)
  useEffect(() => { changed.current = Date.now() }, [busy, empty]) // Stop and Send share one spot, so a press right after it turns is ignored.
  useEffect(() => {
    const kept = draftOf(draftKey)
    if (box.current && kept) {
      box.current.value = kept
      setEmpty(!kept.trim())
      grow(box.current)
      box.current.dispatchEvent(new Event('input'))
    }
    if (!covered && !box.current?.closest('[inert]') && takeComposerFocus()) box.current?.focus({ preventScroll: true })
    const save = () => { if (box.current) keepDraft({ threadId: draftKey, text: box.current.value }) }
    addEventListener('pagehide', save)
    return () => { removeEventListener('pagehide', save); save() }
  }, [draftKey])
  const state = botState(bot)
  const ready = !BLOCKED.includes(state)
  const nothing = empty && !attachments.items.length
  const typing = useTyping(threadId)
  useLayoutEffect(() => { if (covered) typing.stop() }, [covered, typing.stop])
  const dictation = useDictation().on
  const typed = useRef(false)
  const voice = useDictate({ covered, threadId, onText: (text) => {
    const current = box.current
    if (covered || !current || current.closest('[data-thread-view]')?.closest('[inert]')) return
    if (touch && !typed.current) return void (insertAt({ box: current, text }), current.form?.requestSubmit())
    current.focus()
    insertAt({ box: current, text })
  } })
  const listening = voice.phase !== 'idle'
  const opening = voice.phase === 'opening'
  const transcribing = voice.phase === 'transcribing'
  const recording = voice.phase === 'recording'
  const waveform = opening || recording
  const textBox = 'px-1.5 py-0.5 text-base/[1.55] phone:text-[16px]/[1.55] pointer-coarse:text-[16px]/[1.55]'
  const grow = (box: HTMLTextAreaElement) => {
    const held = box.form
    if (held) held.style.height = `${held.offsetHeight}px`
    box.style.height = 'auto'
    box.style.height = `${Math.min(box.scrollHeight, 240)}px`
    if (held) held.style.height = ''
  }
  const mentions = useMentions({ members: members.length ? members : [bot.id], onPicked: (box) => { setEmpty(false); grow(box) } })
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const box = event.currentTarget.elements.namedItem('text')
    if (box instanceof HTMLTextAreaElement) sendDraft(box)
  }
  function sendDraft(box: HTMLTextAreaElement) {
    if (covered || !ready || attachments.uploading) return
    if (!box.value.trim() && !attachments.items.length) return
    onSend(plainText(box.value), mentions.tagged(box.value), box.value)
    clearSent(box)
  }
  const enter = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (dictation && isDictateKey(event)) { event.preventDefault(); return voice.toggle() }
    if (mentions.keys(event)) return
    if (touch || event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.currentTarget.form?.requestSubmit()
  }
  const paste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!event.clipboardData.files.length) return
    event.preventDefault()
    attachments.add(Array.from(event.clipboardData.files))
  }
  return <div className={DOCK}>
    {(attachments.problem || attachments.failed.length > 0) && <div className="mx-auto mb-2 max-h-[20dvh] max-w-[840px] overflow-y-auto px-2">
      <Feedback error message={[attachments.problem, attachments.failed.length && 'Some files didn’t upload. Retry or remove them.'].filter(Boolean).join(' ')} />
      {attachments.failed.map((item) => <div key={item.key} className="flex items-center gap-2 text-sm">
        <span title={item.name} className="min-w-0 flex-1 truncate">{item.name}{item.failure?.timedOut && ' · Timed out'}</span>
        <Button variant="link" size="sm" aria-label={`Retry ${item.name}`} onClick={() => attachments.retry(item.key)}>Retry</Button>
        <Button variant="ghost" size="sm" aria-label={`Remove ${item.name}`} onClick={() => attachments.remove(item.key)}>Remove</Button>
      </div>)}
    </div>}
    {(!ready || state === 'not_answering') && !busy && !quiet && <NotReady bot={bot} />}
    <form className={BOX} onSubmit={submit}>
      {mentions.picker}
      <TypingNow threadId={threadId} />
      {attachments.items.length > attachments.failed.length && <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">{attachments.items.filter((item) => !item.failure).map((each) => each.thumb
        ? <FileTile key={each.key} name={each.name} thumb={each.thumb} busy={!each.file} onRemove={() => attachments.remove(each.key)} />
        : <FileChip key={each.key} name={each.name} image={each.image} detail={each.file ? sizeOf(each.file.size) : 'Uploading…'} busy={!each.file} className="w-[220px] shrink-0" onRemove={() => attachments.remove(each.key)} />)}</div>}
      <Input ref={picker} type="file" multiple hidden onChange={(event) => { attachments.add(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = '' }} />
      <div className={cn('relative flex', waveform && 'invisible')}>
      {opening ? <span role="status" aria-label="Starting microphone" className="visible absolute inset-x-1.5 top-0.5 truncate text-sm/6 text-mute">Starting mic…</span>
        : waveform && <Listening levels={voice.levels} started={voice.started} />}
      <MentionLayer box={box} className={textBox} />
      <Textarea ref={box} variant="composer" name="text" rows={touch ? 1 : 2} aria-label="Message" placeholder={ready && placeholder ? placeholder : placeholderOf(bot)} disabled={!ready} autoFocus={!touch && !covered}
          className={cn(textBox, 'relative min-h-[48px] phone:min-h-0 w-full placeholder:truncate text-ellipsis text-transparent caret-ink selection:bg-ink/20 selection:text-transparent [scrollbar-gutter:stable]')} onKeyDown={enter} onPaste={paste} onBlur={(event) => { keepDraft({ threadId: draftKey, text: event.currentTarget.value }); typing.stop(); mentions.close() }} onClick={(event) => mentions.watch(event.currentTarget)}
          onInput={(event) => { if (covered || !event.nativeEvent.bubbles) return; const box = event.currentTarget; keepDraft({ threadId: draftKey, text: box.value }); setEmpty(!box.value.trim()); if (box.value.trim()) typing.ping(); else typing.stop(); grow(box); mentions.watch(box) }} />
      </div>
      <div className="flex items-center gap-1">
        <Button size="icon" variant="ghost" aria-label="Attach files" title="Attach files" disabled={!ready} onClick={() => picker.current?.click()}><I icon={Attachment01Icon} size={16} /></Button>
        {clear}
        <span className="ml-auto flex items-center gap-2"><PresenceFaces bot={bot} threadId={threadId} members={members} />
          {waveform && <Tooltip label="Cancel (Esc)"><Button size="icon" variant="ghost" aria-label="Cancel recording" onClick={voice.cancel}><I icon={Cancel01Icon} size={16} /></Button></Tooltip>}
          {dictation && !listening && <Tooltip label="Dictate ⌥Space"><Button size="icon" variant="ghost" aria-label="Dictate" disabled={!ready} onPointerDown={() => { typed.current = document.activeElement === box.current }} onClick={() => void voice.start()}><I icon={Mic01Icon} size={16} /></Button></Tooltip>}
          {transcribing ? <span className="shimmer text-caption" role="status">Transcribing…</span>
          : listening ? <Button size="icon" disabled={opening} aria-label="Done" onClick={() => voice.finish()}><I icon={Tick02Icon} className="text-primary-foreground" /></Button>
          : busy && nothing ? <Tooltip label="Stop"><Button variant="destructive" size="icon-tight" aria-label="Stop" onMouseDown={(event) => event.preventDefault()} onPointerDown={() => { pressed.current = 'stop' }} onClick={() => { if (!pressHolds({ pressed: pressed.current, role: 'stop', changedAt: changed.current, now: Date.now() })) return; onStop() }}><span className="size-3 rounded-[3px] bg-current" /></Button></Tooltip>
          : <span className="inline-flex" title={attachments.uploading ? 'Waiting for the upload…' : busy ? 'Send now. It’s answered after the current step' : 'Send (Enter). Shift+Enter for a new line'}><Button type="submit" size="icon-tight" onMouseDown={(event) => event.preventDefault()} aria-label="Send" disabled={!ready || nothing || attachments.uploading}><I icon={CornerDownLeftIcon} className="text-primary-foreground" /></Button></span>}</span>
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
  'blocked': 'Microphone blocked. Allow it in the browser’s site settings.',
  'no-mic': 'No microphone found. Plug one in and try again.',
  'no-key': <>Dictation needs an OpenRouter key. <a href="/settings/models">Add one in Models</a></>,
  'no-credits': 'Your dictation provider is out of credits.',
  'rejected-key': <>OpenRouter didn’t accept the key. <a href="/settings/models">Check it in Models</a></>,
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

const drafts = new Map<string, string>()
const DRAFT = 'openhut.draft.'

export function draftOf(threadId: string): string {
  try { return drafts.get(threadId) ?? localStorage.getItem(DRAFT + threadId) ?? '' } catch { return drafts.get(threadId) ?? '' }
}

export function keepDraft({ threadId, text }: { threadId: string; text: string }) {
  if (text) drafts.set(threadId, text)
  else drafts.delete(threadId)
  try { if (text) localStorage.setItem(DRAFT + threadId, text); else localStorage.removeItem(DRAFT + threadId) } catch { return }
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
  return <Alert variant="warning" className="mx-auto mb-2 max-w-[720px]" role="status" title={bot.healthDetail || undefined}><AlertDescription><b>{bot.name} isn’t ready.</b> {reason} {state === 'no_seat' && <a href="/settings/models">Open Settings › Models</a>}</AlertDescription></Alert>
}

export function ClearChat({ bot, threadId, attachments, disabled }: { bot: Bot; threadId: string; attachments: Attachments; disabled: boolean }) {
  const clearChat = useClearChat({ botId: bot.id, threadId })
  const uploads = attachments.items.flatMap((item) => item.file ? [item.file.path] : [])
  const [asking, setAsking] = useState(false)
  // Permission and history can mount the eraser under a stationary mouse.
  const [hover, setHover] = useState(false)
  return <>
    <Tooltip label="Clear chat" hover={hover && !disabled}>
      <Button size="icon" variant="ghost" aria-label="Clear chat" disabled={disabled} onClick={() => setAsking(true)}
        className={hover ? undefined : 'hover:bg-transparent hover:text-mute'}
        onMouseMove={event => { if (event.movementX || event.movementY) setHover(true) }}
        onMouseLeave={() => setHover(false)}>
        <I icon={EraserIcon} size={16} />
      </Button>
    </Tooltip>
    <ConfirmDialog open={asking} onOpenChange={setAsking} question="Clear this chat?" detail="Memory stays. Files you sent are deleted." action="Clear"
      onConfirm={() => clearChat.mutateAsync({ uploads }).then(() => attachments.clear())} />
  </>
}
