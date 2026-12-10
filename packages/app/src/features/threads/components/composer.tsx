import { useEffect, useRef, useState, type ClipboardEvent, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { keepComposerDown, takeComposerFocus } from '@/lib/layout'
import { CornerDownLeftIcon, Attachment01Icon, Cancel01Icon, EraserIcon, Loading03Icon, Mic01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Tooltip } from '@/components/ui/tooltip'
import { ConfirmDialog } from '@/components/confirm-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { HINT, HIT_44, I, ICON_BUTTON } from '@/components/kit'
import { agentState } from '@/components/status-badge'
import { useClearChat } from '@/features/threads/api/threads'
import { TOUCH, useMedia } from '@/lib/media'
import { sizeOf } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useTyping } from '@/lib/thread-live'
import { PresenceFaces, TypingNow } from '@/features/threads/components/live'
import { FileChip, FileTile, type Attachments } from '@/features/threads/components/file-drop'
import { useMentions } from '@/features/threads/components/mention-picker'
import { MentionLayer } from '@/features/threads/components/mention-layer'
import { plainText } from '@/features/threads/members'
import { wasTypingIn } from '@/lib/native'
import { pressHolds, type Role } from '@/lib/taps'
import { wakeAgent } from '@/lib/queries/agents'
import { useCreditsCard } from '@/features/threads/components/credits'
import { useDictation } from '@/lib/dictation'
import { insertAt, isDictateKey, useDictate } from '@/features/threads/dictation'
import type { Problem } from '@/features/threads/voice'

const DOCK = 'composer-dock shrink-0 px-8 pb-5 transition-[padding] phone:px-4 phone:pb-3'
const BOX = 'relative mx-auto flex max-w-[768px] flex-col gap-2 rounded-[10px] border border-mid bg-card px-3 pt-3 pb-2.5 shadow-[0_1px_2px_oklch(0%_0_0/.05)] transition-[border-color] dark:bg-[color-mix(in_oklch,var(--ink)_4.5%,transparent)] phone:pt-2 phone:pb-2'

export function ComposerSkeleton() {
  return <div className={DOCK}><div className={cn(BOX, 'h-[114.5px] phone:h-[82px]')} /></div>
}

export function Composer({ agent, threadId, busy, quiet, attachments, clear, placeholder, members = [], onSend, onStop, refill }: { agent: Agent; threadId: string; busy: boolean; quiet: boolean; attachments: Attachments; clear?: ReactNode; placeholder?: string; members?: string[]; onSend: (text: string, people: string[]) => void; onStop: () => void; refill?: { text: string; at: number } }) {
  const touch = useMedia(TOUCH)
  const [empty, setEmpty] = useState(true)
  const picker = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const [sent, setSent] = useState(0)
  const refocus = useRef(false)
  const keeper = useRef<HTMLInputElement>(null)
  const pressed = useRef<Role | undefined>(undefined)
  const changed = useRef(0)
  useEffect(() => { changed.current = Date.now() }, [busy, empty]) // Stop and Send share one spot, so a press right after it turns is ignored.
  useEffect(() => {
    if (!refocus.current) return
    refocus.current = false
    box.current?.focus({ preventScroll: true })
  }, [sent])
  useEffect(() => {
    const kept = draftOf(threadId)
    if (box.current && kept) {
      box.current.value = kept
      box.current.dispatchEvent(new Event('input', { bubbles: true }))
    }
    if (takeComposerFocus()) box.current?.focus()
    const save = () => { if (box.current) keepDraft({ threadId, text: box.current.value }) }
    addEventListener('pagehide', save)
    return () => { removeEventListener('pagehide', save); save() }
  }, [threadId])
  useEffect(() => {
    const current = box.current
    if (!current || !refill) return
    current.value = current.value.trim() ? `${current.value}\n${refill.text}` : refill.text
    current.dispatchEvent(new Event('input', { bubbles: true }))
    current.focus()
  }, [refill?.at])
  const state = agentState(agent)
  const ready = !BLOCKED.includes(state)
  const credits = useCreditsCard({ agent, threadId })
  const wake = () => { if (state === 'asleep') wakeAgent({ agentId: agent.id }) }
  useEffect(wake, [agent.id, threadId])
  const nothing = empty && !attachments.items.length
  const typing = useTyping(threadId)
  const dictation = useDictation().on
  const typed = useRef(false)
  const voice = useDictate({ onText: (text) => {
    const current = box.current
    if (!current) return
    if (touch && !typed.current) return void (insertAt({ box: current, text }), current.form?.requestSubmit())
    current.focus()
    insertAt({ box: current, text })
  } })
  const listening = voice.phase !== 'idle'
  const mentions = useMentions({ members: members.length ? members : [agent.id], onPicked: (box) => { setEmpty(false); grow(box) } })
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const box = event.currentTarget.elements.namedItem('text')
    if (!(box instanceof HTMLTextAreaElement) || attachments.uploading) return
    const focused = wasTypingIn(box)
    if (focused) keeper.current?.focus({ preventScroll: true })
    else box.blur()
    if (!box.value.trim() && !attachments.items.length) return void (focused && box.focus())
    onSend(plainText(box.value), mentions.tagged(box.value))
    typing.stop()
    refocus.current = focused
    keepDraft({ threadId, text: '' })
    setEmpty(true)
    setSent((count) => count + 1)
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
    {credits}
    {!credits && (!ready || state === 'not_answering') && !busy && !quiet && <NotReady agent={agent} />}
    <form className={BOX} onSubmit={submit}>
      {mentions.picker}
      <TypingNow threadId={threadId} />
      {attachments.items.length > 0 && <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">{attachments.items.map((each) => each.thumb
        ? <FileTile key={each.key} name={each.name} thumb={each.thumb} busy={!each.file} onRemove={() => attachments.remove(each.key)} />
        : <FileChip key={each.key} name={each.name} image={each.image} detail={each.file ? sizeOf(each.file.size) : 'Uploading…'} busy={!each.file} className="w-[220px] shrink-0" onRemove={() => attachments.remove(each.key)} />)}</div>}
      <Input ref={picker} type="file" multiple hidden onChange={(event) => { attachments.add(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = '' }} />
      <Input ref={keeper} aria-hidden tabIndex={-1} autoComplete="off" className="pointer-events-none absolute size-px border-0 p-0 opacity-0" />
      <div key={sent} className={cn('relative flex', voice.phase === 'recording' && 'invisible')}>
      {voice.phase === 'recording' && <Listening levels={voice.levels} started={voice.started} />}
      <MentionLayer box={box} className="px-1.5 py-0.5 text-base/[1.55] phone:text-[16px]/[1.55]" />
      <Textarea ref={box} variant="composer" name="text" rows={touch ? 1 : 2} aria-label="Message" placeholder={ready && placeholder ? placeholder : placeholderOf(agent)} disabled={!ready} autoFocus={!touch}
          className="relative min-h-[48px] w-full px-1.5 py-0.5 text-base/[1.55] phone:min-h-0 phone:text-[16px]/[1.55] text-transparent caret-ink selection:bg-ink/20 selection:text-transparent [scrollbar-gutter:stable]" onKeyDown={enter} onPaste={paste} onBlur={(event) => { keepDraft({ threadId, text: event.currentTarget.value }); typing.stop(); mentions.close() }} onClick={(event) => mentions.watch(event.currentTarget)}
          onInput={(event) => { const box = event.currentTarget; wake(); keepDraft({ threadId, text: box.value }); setEmpty(!box.value.trim()); if (box.value.trim()) typing.ping(); else typing.stop(); grow(box); mentions.watch(box) }} />
      </div>
      <div className="flex items-center gap-1">
        <Button type="button" variant="bare" className={ICON_BUTTON} aria-label="Attach files" title="Attach files" disabled={!ready} onClick={() => picker.current?.click()}><I icon={Attachment01Icon} size={16} /></Button>
        {clear}
        <span className="ml-auto flex items-center gap-2"><PresenceFaces agent={agent} threadId={threadId} members={members} />
          {voice.phase === 'transcribing' && <span className="text-[13px] text-mute" role="status">Transcribing…</span>}
          {voice.phase === 'recording' && <Tooltip label="Cancel (Esc)"><Button type="button" variant="bare" className={ICON_BUTTON} aria-label="Cancel recording" onClick={voice.cancel}><I icon={Cancel01Icon} size={16} /></Button></Tooltip>}
          {dictation && !listening && <Tooltip label="Dictate ⌥Space"><Button type="button" variant="bare" className={ICON_BUTTON} aria-label="Dictate" disabled={!ready} onPointerDown={() => { typed.current = document.activeElement === box.current }} onClick={() => void voice.start()}><I icon={Mic01Icon} size={16} /></Button></Tooltip>}
          {listening ? <Button type="button" size="icon" className={cn('rounded-full', HIT_44, voice.phase === 'transcribing' && 'bg-hover')} aria-label={voice.phase === 'recording' ? 'Done' : 'Transcribing'} disabled={voice.phase === 'transcribing'} onClick={voice.finish}>{voice.phase === 'recording' ? <I icon={Tick02Icon} className="text-primary-foreground" /> : <I icon={Loading03Icon} className="animate-spin text-ink" />}</Button>
          : busy && nothing ? <Tooltip label="Stop"><Button type="button" size="icon" className={cn('rounded-lg', HIT_44)} aria-label="Stop" onMouseDown={(event) => event.preventDefault()} onPointerDown={() => { pressed.current = 'stop' }} onClick={() => { if (!pressHolds({ pressed: pressed.current, role: 'stop', changedAt: changed.current, now: Date.now() })) return; keepComposerDown(); onStop() }}><span className="size-2.5 rounded-[2px] bg-primary-foreground" /></Button></Tooltip>
          : <span className="inline-flex" title={attachments.uploading ? 'Waiting for the upload…' : busy ? 'Send now. It’s answered after the current step' : 'Send (Enter). Shift+Enter for a new line'}><Button type="submit" size="icon" className={cn('rounded-lg', HIT_44)} onMouseDown={(event) => event.preventDefault()} aria-label="Send" disabled={!ready || nothing || attachments.uploading}><I icon={CornerDownLeftIcon} className="text-primary-foreground" /></Button></span>}</span>
      </div>
    </form>
    {voice.problem && <VoiceProblem problem={voice.problem} onRetry={voice.canRetry ? voice.retry : undefined} />}
  </div>
}

function Listening({ levels, started }: { levels: number[]; started: number }) {
  const seconds = Math.max(0, Math.floor((Date.now() - started) / 1000))
  return <div className="visible absolute inset-x-0 top-0 flex h-[25px] items-center gap-2.5 px-1.5" role="status" aria-label="Recording">
    <span className="size-2 shrink-0 animate-[blinkdot_1.2s_infinite] rounded-full bg-fail" />
    <span className="flex h-[22px] flex-1 items-center justify-end gap-0.5 overflow-hidden">{levels.map((level, index) => <i key={index} className="h-[clamp(3px,calc(3px+var(--i)*40px),22px)] w-[2px] shrink-0 rounded-full bg-ink/75" style={{ '--i': level } as CSSProperties} />)}</span>
    <span className="font-mono text-xs text-body tabular-nums">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
  </div>
}

const PROBLEMS: Record<Problem, ReactNode> = {
  'blocked': 'Microphone blocked. Allow it in the browser’s site settings.',
  'no-mic': 'No microphone found. Plug one in and try again.',
  'no-key': <>Dictation needs an OpenRouter key. <a href="/settings/models">Add one in Models</a></>,
  'no-credits': 'Out of credits. Dictation uses the same balance as chat.',
  'rejected-key': <>OpenRouter didn’t accept the key. <a href="/settings/models">Check it in Models</a></>,
  'rate-limit': 'Too many recordings at once. Your recording was kept.',
  'failed': 'Couldn’t transcribe. Your recording was kept.',
  'empty': 'No words heard. Try again closer to the mic.',
}

function VoiceProblem({ problem, onRetry }: { problem: Problem; onRetry?: () => void }) {
  return <p className={cn(HINT, 'mx-auto mt-2 flex max-w-[768px] items-center gap-1.5 px-1 text-fail [&_a]:text-fail [&_a]:underline')} role="alert">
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

function grow(box: HTMLTextAreaElement) {
  box.style.height = 'auto'
  box.style.height = `${Math.min(box.scrollHeight, 240)}px`
}

const BLOCKED: string[] = ['no_seat', 'setup_failed']

function placeholderOf(agent: Agent) {
  const state = agentState(agent)
  if (!BLOCKED.includes(state)) return `Message ${agent.name}`
  return `${agent.name} isn’t ready yet`
}

function NotReady({ agent }: { agent: Agent }) {
  const state = agentState(agent)
  const reason = {
    starting: 'It\'s still waking up. You can type as soon as it answers.',
    no_seat: 'Its model isn\'t connected.',
    setup_failed: agent.healthDetail,
    not_answering: 'It restarts on its own.',
    asleep: '',
    missing: 'It comes back by itself within 30 seconds.',
    running: '',
  }[state]
  return <Alert variant="warning" className="mx-auto mb-2 max-w-[720px]" role="status" title={agent.healthDetail || undefined}><AlertDescription><b>{agent.name} isn’t ready.</b> {reason} {state === 'no_seat' && <a href="/settings/models">Open Settings › Models</a>}</AlertDescription></Alert>
}

export function ClearChat({ agent, threadId, attachments, disabled }: { agent: Agent; threadId: string; attachments: Attachments; disabled: boolean }) {
  const clearChat = useClearChat({ agentId: agent.id, threadId })
  const uploads = attachments.items.flatMap((item) => item.file ? [item.file.path] : [])
  const [asking, setAsking] = useState(false)
  return <>
    <Tooltip label="Clear chat"><Button type="button" variant="bare" className={ICON_BUTTON} aria-label="Clear chat" disabled={disabled} onClick={() => setAsking(true)}><I icon={EraserIcon} size={16} /></Button></Tooltip>
    <ConfirmDialog open={asking} onOpenChange={setAsking} question="Clear this chat?" detail="Memory stays. Files you sent are deleted." action="Clear"
      onConfirm={() => clearChat.mutateAsync({ uploads }).then(() => attachments.clear())} />
  </>
}
