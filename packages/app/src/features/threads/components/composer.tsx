import { instantMotion } from '@/lib/motion'
import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { keepComposerDown, releaseComposer, takeComposerFocus } from '@/lib/layout'
import { CornerDownLeftIcon, Attachment01Icon, Cancel01Icon, EraserIcon, Mic01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Feedback } from '@/components/feedback'
import { Tooltip } from '@/components/ui/tooltip'
import { ConfirmDialog } from '@/components/confirm-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { HINT, HIT_44, I, ICON_BUTTON } from '@/components/kit'
import { botState } from '@/components/status-badge'
import { useClearChat } from '@/features/threads/api/threads'
import { PHONE, TOUCH, useMedia } from '@/lib/media'
import { sizeOf } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useTyping } from '@/lib/thread-live'
import { PresenceFaces, TypingNow } from '@/features/threads/components/live'
import { FileChip, FileTile, type Attachments } from '@/features/threads/components/file-drop'
import { useMentions } from '@/features/threads/components/mention-picker'
import { MentionLayer } from '@/features/threads/components/mention-layer'
import { plainText } from '@/features/threads/members'
import { clearSent, pressHolds, type Role } from '@/lib/taps'
import { wakeBot } from '@/lib/queries/bots'
import { PhoneComposerIcon } from './phone-composer-icon'
import { PhoneDictation, type Meter } from './phone-dictation'
import { useDictation } from '@/lib/dictation'
import { insertAt, isDictateKey, useDictate } from '@/features/threads/dictation'
import type { Problem } from '@/features/threads/voice'

const DOCK = 'composer-dock shrink-0 px-8 pb-5 transition-[padding] phone:px-3 phone:pb-1.5'
const CARD = 'phone:gap-1 phone:rounded-[10px] phone:px-1 phone:pt-2 phone:pb-[52px]'
const PILL = 'phone:flex-row phone:items-center phone:py-0.5'
const MORPH = { duration: 220, easing: 'cubic-bezier(.455,.03,.515,.955)' }
const BOX = 'relative mx-auto flex max-w-[840px] flex-col gap-2 rounded-[10px] border border-mid focus-within:border-ink/24 bg-card px-3 pt-3 pb-2.5 transition-[border-color] dark:bg-[color-mix(in_oklch,var(--ink)_4.5%,transparent)] phone:pt-2 phone:pb-2'

export function ComposerSkeleton() {
  return <div className={DOCK}><div className={cn(BOX, CARD, PILL, 'h-[114.5px] phone:h-[50px]')} /></div>
}

export function Composer({ covered = false, bot, threadId, draftKey = threadId, busy, quiet, attachments, clear, placeholder, members = [], onSend, onStop }: { covered?: boolean; bot: Bot; threadId: string; draftKey?: string; busy: boolean; quiet: boolean; attachments: Attachments; clear?: ReactNode; placeholder?: string; members?: string[]; onSend: (text: string, people: string[], typed: string) => void; onStop: () => void }) {
  const touch = useMedia(TOUCH)
  const phone = useMedia(PHONE)
  const form = useRef<HTMLFormElement>(null)
  const [tall, setTall] = useState(false)
  const slot = useRef(0)
  const from = useRef<{ dictating: boolean; top: number; height: number; rects: Map<Element, DOMRect> } | undefined>(undefined)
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
    if (!covered && !box.current?.closest('[inert]') && takeComposerFocus()) box.current?.focus()
    const save = () => { if (box.current) keepDraft({ threadId: draftKey, text: box.current.value }) }
    addEventListener('pagehide', save)
    return () => { removeEventListener('pagehide', save); save() }
  }, [draftKey])
  const state = botState(bot)
  const ready = !BLOCKED.includes(state)
  const wake = () => { if (!covered && state === 'asleep') void wakeBot({ botId: bot.id }).catch(() => undefined) }
  useEffect(wake, [bot.id, threadId, covered])
  const nothing = empty && !attachments.items.length
  const typing = useTyping(threadId)
  useLayoutEffect(() => {
    const editor = box.current
    if (covered) typing.stop()
    return () => releaseComposer(editor)
  }, [covered, typing.stop])
  const dictation = useDictation().on
  const typed = useRef(false)
  const meter = useRef<Meter>(null)
  const voice = useDictate({ covered, threadId, onLevel: phone ? (level) => meter.current?.push(level) : undefined, onText: (text, send) => {
    const current = box.current
    if (covered || !current || current.closest('[data-thread-view]')?.closest('[inert]')) return
    if (phone) {
      insertAt({ box: current, text, notify: !send || !ready || attachments.uploading })
      if (send) sendDraft(current)
      return
    }
    if (touch && !typed.current) return void (insertAt({ box: current, text }), current.form?.requestSubmit())
    current.focus()
    insertAt({ box: current, text })
  } })
  const listening = voice.phase !== 'idle'
  const opening = voice.phase === 'opening'
  const transcribing = voice.phase === 'transcribing'
  const recording = voice.phase === 'recording'
  const phoneVoice = phone && listening
  const waveform = !phone && (opening || recording)
  const pill = phone && !tall && !attachments.items.length
  // Center the caret and the mention overlay in the same 44px target as the side buttons.
  const textBox = cn('px-1.5 py-0.5 text-base/[1.55] phone:text-[16px]/[1.55] pointer-coarse:text-[16px]/[1.55]', pill && 'phone:py-[calc((44px-1lh)/2)]')
  const size = (box: HTMLTextAreaElement) => {
    const held = box.form
    if (held) held.style.height = `${held.offsetHeight}px`
    box.style.height = 'auto'
    box.style.height = phone && !box.value ? '' : `${Math.min(box.scrollHeight, phone ? 104 : 240)}px`
    if (held) held.style.height = ''
  }
  const wrap = (next: boolean) => {
    const element = form.current
    if (next === tall) return
    if (element && !instantMotion()) from.current = { dictating: element.hasAttribute('data-voice'), top: element.getBoundingClientRect().top, height: element.getBoundingClientRect().height, rects: new Map([...element.querySelectorAll('[data-flip]')].map((each) => [each, each.getBoundingClientRect()])) }
    setTall(next)
  }
  const grow = (box: HTMLTextAreaElement) => {
    if (pill) slot.current = innerWidth(box)
    if (phone) wrap(box.value.includes('\n') || textWidth(box) > slot.current)
    size(box)
  }
  useLayoutEffect(() => {
    const element = form.current
    const was = from.current
    from.current = undefined
    if (box.current) size(box.current)
    if (!element || !was || instantMotion()) return
    element.animate([{ height: `${was.height}px`, overflow: 'hidden' }, { height: `${element.getBoundingClientRect().height}px`, overflow: 'hidden' }], MORPH)
    for (const [each, rect] of was.rects) {
      if (was.dictating && !pill) {
        each.animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], MORPH)
        continue
      }
      const now = each.getBoundingClientRect()
      const dy = each.matches('[data-editor]') ? rect.top - was.top - (now.top - element.getBoundingClientRect().top) : 0
      each.animate([{ translate: `${rect.left - now.left}px ${dy}px` }, { translate: 'none' }], MORPH)
    }
    for (const each of element.querySelectorAll('[data-reveal]')) each.animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], MORPH)
  }, [pill])
  const mentions = useMentions({ members: members.length ? members : [bot.id], onPicked: (box) => { setEmpty(false); grow(box) } })
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const box = event.currentTarget.elements.namedItem('text')
    if (phone && listening) {
      if (recording && ready && !attachments.uploading) voice.finish(true)
      return
    }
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
        <Button type="button" variant="link" size="sm" aria-label={`Retry ${item.name}`} onClick={() => attachments.retry(item.key)}>Retry</Button>
        <Button type="button" variant="ghost" size="sm" aria-label={`Remove ${item.name}`} onClick={() => attachments.remove(item.key)}>Remove</Button>
      </div>)}
    </div>}
    {(!ready || state === 'not_answering') && !busy && !quiet && <NotReady bot={bot} />}
    <form ref={form} data-voice={phoneVoice || undefined} className={cn(BOX, phone && CARD, pill && PILL)} onSubmit={submit} data-keeps-keyboard>
      {mentions.picker}
      <TypingNow threadId={threadId} />
      {phone && (dictation || listening) && <PhoneDictation voice={voice} meter={meter} empty={nothing} canSend={ready && !attachments.uploading} />}
      {attachments.items.length > attachments.failed.length && <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">{attachments.items.filter((item) => !item.failure).map((each) => each.thumb
        ? <FileTile key={each.key} name={each.name} thumb={each.thumb} busy={!each.file} onRemove={() => attachments.remove(each.key)} />
        : <FileChip key={each.key} name={each.name} image={each.image} detail={each.file ? sizeOf(each.file.size) : 'Uploading…'} busy={!each.file} className="w-[220px] shrink-0" onRemove={() => attachments.remove(each.key)} />)}</div>}
      <Input ref={picker} type="file" multiple hidden onChange={(event) => { attachments.add(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = '' }} />
      <div data-flip data-editor inert={phoneVoice && pill} className={cn('relative flex', pill && 'draft-side', pill ? 'min-w-0 flex-1' : 'phone:mx-1', waveform && 'invisible')}>
      {!phone && opening ? <span role="status" aria-label="Starting microphone" className="visible absolute inset-x-1.5 top-0.5 truncate text-sm/6 text-mute">Starting mic…</span>
        : waveform && <Listening levels={voice.levels} started={voice.started} />}
      <MentionLayer box={box} className={textBox} />
      <Textarea ref={box} variant="composer" name="text" rows={touch ? 1 : 2} aria-label="Message" readOnly={phoneVoice} placeholder={ready && placeholder ? placeholder : placeholderOf(bot)} disabled={!ready} autoFocus={!touch && !covered}
          className={cn(textBox, 'relative min-h-[48px] w-full placeholder:truncate text-ellipsis text-transparent caret-ink selection:bg-ink/20 selection:text-transparent [scrollbar-gutter:stable]', pill ? 'phone:min-h-11' : 'phone:min-h-0')} onKeyDown={enter} onPaste={paste} onBlur={(event) => { keepDraft({ threadId: draftKey, text: event.currentTarget.value }); typing.stop(); mentions.close() }} onClick={(event) => mentions.watch(event.currentTarget)}
          onInput={(event) => { if (covered || !event.nativeEvent.bubbles) return; const box = event.currentTarget; wake(); keepDraft({ threadId: draftKey, text: box.value }); setEmpty(!box.value.trim()); if (box.value.trim()) typing.ping(); else typing.stop(); grow(box); mentions.watch(box) }} />
      </div>
      <div inert={phoneVoice} className={cn('flex items-center gap-1', pill ? 'contents' : 'phone:absolute phone:inset-x-1 phone:bottom-0.5')}>
        <Button type="button" variant="bare" data-flip className={cn(ICON_BUTTON, 'phone:size-11 phone:text-ink', phone && 'draft-side', pill && 'order-first')} aria-label="Attach files" title="Attach files" disabled={!ready} onClick={() => picker.current?.click()}>{phone ? <PhoneComposerIcon name="plus" /> : <I icon={Attachment01Icon} size={16} />}</Button>
        {!pill && clear && <span data-reveal className={cn('flex', phone && 'draft-side')}>{clear}</span>}
        <span data-flip className={cn('ml-auto flex items-center gap-2 phone:gap-0', phone && 'draft-side', pill && 'order-last')}>{!pill && <PresenceFaces bot={bot} threadId={threadId} members={members} />}
          {phone && (dictation || listening) && <Button type="button" variant="bare" className="grid size-11 shrink-0 touch-manipulation place-items-center rounded-lg text-ink select-none active:opacity-70" aria-label="Dictate" disabled={!ready} onMouseDown={(event) => event.preventDefault()} onClick={() => void voice.start()}><PhoneComposerIcon name="mic" /></Button>}
          {!phone && (opening || recording) && <Tooltip label="Cancel (Esc)"><Button type="button" variant="bare" className={ICON_BUTTON} aria-label="Cancel recording" onClick={voice.cancel}><I icon={Cancel01Icon} size={16} /></Button></Tooltip>}
          {!phone && dictation && !listening && <Tooltip label="Dictate ⌥Space"><Button type="button" variant="bare" className={ICON_BUTTON} aria-label="Dictate" disabled={!ready} onPointerDown={() => { typed.current = document.activeElement === box.current }} onClick={() => void voice.start()}><I icon={Mic01Icon} size={16} /></Button></Tooltip>}
          {!phone && transcribing ? <span className="shimmer text-[13px]" role="status">Transcribing…</span>
          : !phone && listening ? <Button type="button" size="icon" disabled={opening} aria-label="Done" onClick={() => voice.finish()}><I icon={Tick02Icon} className="text-primary-foreground" /></Button>
          : busy && nothing ? <Tooltip label="Stop"><Button type="button" size="icon" className={cn(HIT_44, 'size-[30px] rounded-lg bg-[#c10007]/[.04] text-[#c10007] hover:bg-[#c10007]/[.08] dark:bg-[#ff6467]/[.07] dark:text-[#ff6467] dark:hover:bg-[#ff6467]/[.12] phone:mx-[7px] phone:size-[30px]')} aria-label="Stop" onMouseDown={(event) => event.preventDefault()} onPointerDown={() => { pressed.current = 'stop' }} onClick={() => { if (!pressHolds({ pressed: pressed.current, role: 'stop', changedAt: changed.current, now: Date.now() })) return; keepComposerDown(form.current); onStop() }}><span className="size-3 rounded-[3px] bg-current" /></Button></Tooltip>
          : <span className="inline-flex" title={attachments.uploading ? 'Waiting for the upload…' : busy ? 'Send now. It’s answered after the current step' : 'Send (Enter). Shift+Enter for a new line'}><Button type="submit" size="icon" className={cn('rounded-lg', HIT_44, 'phone:mx-[7px] phone:size-[30px] phone:disabled:bg-ink/12 phone:disabled:opacity-100 phone:disabled:[&_svg]:text-ink/40')} onMouseDown={(event) => event.preventDefault()} aria-label="Send" disabled={!ready || nothing || attachments.uploading}>{phone ? <PhoneComposerIcon name="arrow" /> : <I icon={CornerDownLeftIcon} className="text-primary-foreground" />}</Button></span>}</span>
      </div>
    </form>
    {voice.problem && <VoiceProblem problem={voice.problem} onRetry={voice.canRetry ? voice.retry : undefined} />}
  </div>
}

function Listening({ levels, started }: { levels: number[]; started: number }) {
  const seconds = Math.max(0, Math.floor((Date.now() - started) / 1000))
  return <div className="visible absolute inset-x-0 top-0.5 flex h-[25px] items-center gap-2.5 px-1.5" role="status" aria-label="Recording">
    <span className="size-2 shrink-0 animate-[blinkdot_1.2s_infinite] rounded-full bg-fail" />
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
  return <p className={cn(HINT, 'mx-auto mt-2 flex max-w-[840px] items-center gap-1.5 px-1 text-fail [&_a]:text-fail [&_a]:underline')} role="alert">
    <span className="size-1.5 shrink-0 rounded-full bg-fail" />
    <span>{PROBLEMS[problem]}</span>
    {onRetry && <Button type="button" variant="link" className="text-xs font-normal text-fail underline" onClick={onRetry}>Try again</Button>}
  </p>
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

const ruler = document.createElement('canvas').getContext('2d')
function innerWidth(box: HTMLTextAreaElement) {
  const style = getComputedStyle(box)
  return box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 2
}

function textWidth(box: HTMLTextAreaElement) {
  if (!ruler) return 0
  ruler.font = getComputedStyle(box).font
  return ruler.measureText(box.value).width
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
  return <>
    <Tooltip label="Clear chat"><Button type="button" variant="bare" className={ICON_BUTTON} aria-label="Clear chat" disabled={disabled} onClick={() => setAsking(true)}><I icon={EraserIcon} size={16} /></Button></Tooltip>
    <ConfirmDialog open={asking} onOpenChange={setAsking} question="Clear this chat?" detail="Memory stays. Files you sent are deleted." action="Clear"
      onConfirm={() => clearChat.mutateAsync({ uploads }).then(() => attachments.clear())} />
  </>
}
