import { PageHeader, DesktopNav } from '@/components/ui/page-header'
import { PHONE, useMedia } from '@/lib/media'
import { useId, useRef, useState } from 'react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { ConfirmDialog } from '@/components/confirm-button'
import { Feedback } from '@/components/feedback'
import { Button } from '@/components/ui/button'
import { DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { DialogCard } from '@/components/window'
import { useUpdateBot } from '@/db/bots'
import { Face } from '@/components/bot-face'
import { useGitHubFace } from '@/features/bots/github-face'
import { cn } from '@/lib/utils'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { DEFAULT_SOUL, SOUL_MAX, soulOf } from '@openhut/common/bots/soul.ts'

export function SyncFace({ bot }: { bot: Bot }) {
  useGitHubFace(bot)
  return null
}

export function DoesDialog({ bot, tab: first = 'instructions', onClose }: { bot: Bot; tab?: 'instructions' | 'soul'; onClose: () => void }) {
  const phone = useMedia(PHONE)
  const start = !phone && bot.canEdit ? first : undefined
  const formId = useId()
  const updateBot = useUpdateBot(bot.id)
  const [tab, setTab] = useState(first)
  const soulRef = useRef<HTMLTextAreaElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const [discard, setDiscard] = useState(false)
  const changes = () => {
    const data = new FormData(form.current ?? undefined)
    const field = (name: string) => String(data.get(name) ?? '')
    const soul = field('soul')
    return { ...field('summary').trim() !== bot.summary && { summary: field('summary').trim() }, ...field('instructions') !== bot.instructions && { instructions: field('instructions') }, ...soul !== soulOf(bot.soul) && { soul: soul.trim() === DEFAULT_SOUL ? '' : soul } }
  }
  const save = updateBot.isPending ? 'Saving…' : 'Save'
  const leave = () => Object.keys(changes()).length ? setDiscard(true) : onClose()
  return <DialogCard phoneTitle="What it does"
    phoneAction={bot.canEdit && <Button form={formId} type="submit" variant="action" disabled={updateBot.isPending}>{save}</Button>}
    onClose={leave} className="w-[560px] phone:gap-3 phone:px-4 phone:pt-0 phone:in-data-keyboard:gap-2 phone:in-data-keyboard:pb-2">
    <ConfirmDialog open={discard} onOpenChange={setDiscard} question="Discard your changes?" detail={`What you typed for ${bot.name} won’t be saved.`} action="Discard" onConfirm={onClose} />
    <form ref={form} id={formId} className="contents" onSubmit={(event) => {
      event.preventDefault()
      const patch = changes()
      if (Object.keys(patch).length) updateBot.mutate(patch, { onSuccess: onClose })
      else onClose()
    }}>
      {!phone && <PageHeader as={DialogTitle} trailing={<DesktopNav onClick={leave} />} title={<><Face bot={bot} size={36} />What it does</>} className="mb-0 w-full px-0 text-left" />}
      <Input autoFocus={start === 'instructions'} className={cn('phone:h-11 phone:shrink-0', PLAIN)} name="summary" aria-label="What it does, in one line" maxLength={200} readOnly={!bot.canEdit} defaultValue={bot.summary} placeholder={bot.canEdit ? 'One line, like: Fixes red builds on main.' : 'No one-line job yet'} autoComplete="off" />
      <div className="flex shrink-0 flex-wrap items-center">
        <ToggleGroup className="phone:[&>button]:h-11" variant="segmented" aria-label="Show" value={tab} onPick={(value) => setTab(value as 'instructions' | 'soul')}>
          <ToggleGroupItem value="instructions">Instructions</ToggleGroupItem>
          <ToggleGroupItem value="soul">Soul</ToggleGroupItem>
        </ToggleGroup>
        {tab === 'soul' && bot.canEdit && <Button variant="quiet" size="sm" className="ml-auto" onClick={() => { if (soulRef.current) soulRef.current.value = DEFAULT_SOUL }}>Reset to default</Button>}
      </div>
      <Textarea name="instructions" aria-label="Instructions" hidden={tab !== 'instructions'} maxLength={20000} readOnly={!bot.canEdit} defaultValue={bot.instructions} placeholder={bot.canEdit ? `What does ${bot.name} do? Who does it answer, and what must it never do?` : 'No instructions yet'}
        className={cn(BOX, PLAIN)} />
      <Textarea ref={soulRef} autoFocus={start === 'soul'} name="soul" aria-label="Soul" hidden={tab !== 'soul'} maxLength={SOUL_MAX} readOnly={!bot.canEdit} defaultValue={soulOf(bot.soul)} className={cn(BOX, PLAIN)} />
      <p className={cn('m-0 -mt-1 text-xs text-mute phone:in-data-keyboard:hidden', tab !== 'soul' && 'invisible phone:hidden')}>Who {bot.name} is and how it sounds, in every chat.{bot.canEdit && ' It can change this itself when you ask; you’ll see each change and can undo it.'}</p>
      <Feedback error={updateBot.error} message={updateBot.error?.message} />
      {!phone && <div className="flex shrink-0 items-center gap-2">
        <span className="ml-auto flex gap-2"><Button data-cancel variant="secondary" onClick={leave}>{bot.canEdit ? 'Cancel' : 'Close'}</Button>{bot.canEdit && <Button type="submit" disabled={updateBot.isPending}>{save}</Button>}</span>
      </div>}
    </form>
  </DialogCard>
}

const PLAIN = 'read-only:rounded-none read-only:border-transparent read-only:px-0'
const BOX = 'h-[min(320px,42dvh)] field-sizing-fixed resize-none overflow-y-auto rounded-lg font-sans text-sm phone:h-auto phone:flex-1 phone:min-h-20'
