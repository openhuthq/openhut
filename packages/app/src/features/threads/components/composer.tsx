import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { keepComposerDown, takeComposerFocus } from '@/lib/layout'
import { ArrowUp02Icon, Attachment01Icon, EraserIcon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Alert } from '@/components/ui/alert'
import { Tooltip } from '@/components/ui/tooltip'
import { ConfirmDialog } from '@/components/confirm-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Orb } from '@/components/orb'
import { Textarea } from '@/components/ui/textarea'
import { HINT, HIT_44, I, ICON_BUTTON } from '@/components/kit'
import { agentState } from '@/components/status-badge'
import { useClearChat } from '@/features/threads/api/threads'
import { TOUCH, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'
import { useTyping } from '@/lib/thread-live'
import { PresenceFaces, TypingNow } from '@/features/threads/components/live'
import { FileChip, type Attachments } from '@/features/threads/components/file-drop'
import { useMentions } from '@/features/threads/components/mention-picker'
import { MentionLayer } from '@/features/threads/components/mention-layer'
import { plainText } from '@/features/threads/members'
import { wasTypingIn } from '@/lib/native'
import { pressHolds, type Role } from '@/lib/taps'
import { wakeAgent } from '@/lib/queries/agents'
import { useCreditsCard } from '@/features/threads/components/credits'
import { MachineChip } from '@/features/threads/components/machine'

export function ComposerSkeleton() {
  return <div className="shrink-0 px-8 pb-5 transition-[padding] phone:px-4 phone:pb-3"><div className="mx-auto h-[108px] max-w-[768px] rounded-xl border border-hair bg-sidebar phone:h-[82px]" /></div>
}

export function Composer({ agent, threadId, busy, quiet, attachments, clear, placeholder, members = [], onSend, onStop }: { agent: Agent; threadId: string; busy: boolean; quiet: boolean; attachments: Attachments; clear?: ReactNode; placeholder?: string; members?: string[]; onSend: (text: string, people: string[]) => void; onStop: () => void }) {
  const touch = useMedia(TOUCH)
  const [empty, setEmpty] = useState(true)
  const picker = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const [sent, setSent] = useState(0)
  const refocus = useRef(false)
  const pressed = useRef<Role | undefined>(undefined)
  const changed = useRef(0)
  useEffect(() => { changed.current = Date.now() }, [busy])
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
  const state = agentState(agent)
  const ready = !BLOCKED.includes(state)
  const credits = useCreditsCard({ agent, threadId })
  const wake = () => { if (state === 'asleep') wakeAgent({ agentId: agent.id }) }
  useEffect(wake, [agent.id, threadId])
  const starting = state === 'starting' || state === 'missing'
  const nothing = empty && !attachments.items.length
  const typing = useTyping(threadId)
  const mentions = useMentions({ members: members.length ? members : [agent.id], onPicked: (box) => { setEmpty(false); grow(box) } })
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const box = event.currentTarget.elements.namedItem('text')
    const tapped = (event.nativeEvent as SubmitEvent).submitter
    if (tapped && !pressHolds({ pressed: pressed.current, role: busy ? 'stop' : 'send', changedAt: changed.current, now: Date.now() })) return
    if (busy) { keepComposerDown(); return onStop() }
    if (!(box instanceof HTMLTextAreaElement) || attachments.uploading) return
    const focused = wasTypingIn(box)
    box.blur()
    if (!box.value.trim() && !attachments.items.length) return void (focused && box.focus())
    onSend(plainText(box.value), mentions.tagged(box.value))
    typing.stop()
    refocus.current = focused
    keepDraft({ threadId, text: '' })
    setEmpty(true)
    setSent((count) => count + 1)
  }
  const enter = (event: KeyboardEvent<HTMLTextAreaElement>) => {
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
  return <div className="composer-dock shrink-0 px-8 pb-5 transition-[padding] phone:px-4 phone:pb-3">
    {credits}
    {!credits && (!ready || state === 'not_answering') && !busy && !quiet && <NotReady agent={agent} />}
    {!credits && starting && <p className={cn(HINT, 'mx-auto mb-2 flex max-w-[768px] items-center gap-1.5')} role="status"><Orb state="connecting" size={16} />Starting… your message will send.</p>}
    <form className="relative mx-auto flex max-w-[768px] flex-col gap-2 rounded-[10px] border border-[color-mix(in_oklch,var(--ink)_12%,transparent)] bg-card px-3 pt-3 pb-2.5 shadow-[0_1px_2px_oklch(0%_0_0/.05)] transition-[border-color] focus-within:border-[color-mix(in_oklch,var(--ink)_24%,transparent)] dark:border-[color-mix(in_oklch,var(--ink)_15%,transparent)] dark:bg-[color-mix(in_oklch,var(--ink)_4.5%,transparent)] phone:pt-2 phone:pb-2" onSubmit={submit}>
      {mentions.picker}
      <TypingNow threadId={threadId} />
      {attachments.items.length > 0 && <div className="flex flex-wrap gap-1.5">{attachments.items.map((each) => <FileChip key={each.key} name={each.name} image={each.image} thumb={each.thumb} busy={!each.file} onRemove={() => attachments.remove(each.key)} />)}</div>}
      <Input ref={picker} type="file" multiple hidden onChange={(event) => { attachments.add(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = '' }} />
      <div key={sent} className="relative flex">
      <MentionLayer box={box} className="px-1.5 py-0.5 text-[15px]/[1.55] phone:text-[16px]/[1.55]" />
      <Textarea ref={box} variant="composer" name="text" rows={touch ? 1 : 2} aria-label="Message" placeholder={ready && placeholder ? placeholder : placeholderOf(agent)} disabled={!ready} autoFocus={!touch}
          className="relative min-h-[48px] w-full px-1.5 py-0.5 text-[15px]/[1.55] phone:min-h-0 phone:text-[16px]/[1.55] text-transparent caret-ink selection:bg-ink/20 selection:text-transparent [scrollbar-gutter:stable]" onKeyDown={enter} onPaste={paste} onBlur={(event) => { keepDraft({ threadId, text: event.currentTarget.value }); typing.stop(); mentions.close() }} onClick={(event) => mentions.watch(event.currentTarget)}
          onInput={(event) => { const box = event.currentTarget; wake(); keepDraft({ threadId, text: box.value }); setEmpty(!box.value.trim()); if (box.value.trim()) typing.ping(); else typing.stop(); grow(box); mentions.watch(box) }} />
      </div>
      <div className="flex items-center gap-1">
        <Button type="button" variant="bare" className={ICON_BUTTON} aria-label="Attach files" title="Attach files" disabled={!ready} onClick={() => picker.current?.click()}><I icon={Attachment01Icon} size={16} /></Button>
        {clear}
        <span className="ml-auto flex items-center gap-2"><PresenceFaces agent={agent} threadId={threadId} members={members} /><Button type="submit" variant="send" className={cn('rounded-full', HIT_44)} onMouseDown={(event) => event.preventDefault()} onPointerDown={() => { pressed.current = busy ? 'stop' : 'send' }} aria-label={busy ? 'Stop' : 'Send'} title={busy ? 'Stop' : 'Send (Enter). Shift+Enter for a new line'} disabled={!busy && (!ready || nothing || attachments.uploading)}>{busy ? <span className="size-2.5 rounded-[2px] bg-primary-foreground" /> : <I icon={ArrowUp02Icon} className="text-primary-foreground" />}</Button></span>
      </div>
    </form>
    <MachineChip agent={agent} />
  </div>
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
    starting: 'It\'s still starting. You can type as soon as it answers.',
    no_seat: 'Its model isn\'t connected.',
    setup_failed: agent.healthDetail,
    not_answering: 'It restarts on its own.',
    asleep: '',
    missing: 'It comes back by itself within 30 seconds.',
    running: '',
  }[state]
  return <Alert variant="warning" className="max-w-[768px]" role="status" title={agent.healthDetail || undefined}><b>{agent.name} isn’t ready.</b> {reason} {state === 'no_seat' && <a href="/settings/models">Open Settings › Models</a>}</Alert>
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
