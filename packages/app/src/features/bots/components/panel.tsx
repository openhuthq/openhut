import { PageHeader, DesktopNav } from '@/components/page-header'
import { PHONE, useMedia } from '@/lib/media'
import { useId, useRef, useState } from 'react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Button } from '@/components/ui/button'
import { DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { DialogCard } from '@/components/kit'
import { useUpdateBot } from '@/lib/queries/bots'
import { Face } from '@/components/bot-face'
import { useGitHubFace } from '@/features/bots/github-face'
import { formValues } from '@/lib/form'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { DEFAULT_SOUL, SOUL_MAX, soulOf } from '@openhut/common/bots/soul.ts'

export function SyncFace({ bot }: { bot: Bot }) {
  useGitHubFace(bot)
  return null
}

export function DoesDialog({ bot, tab: first = 'instructions', onClose }: { bot: Bot; tab?: 'instructions' | 'soul'; onClose: () => void }) {
  const phone = useMedia(PHONE)
  const formId = useId()
  const updateBot = useUpdateBot(bot.id)
  const [tab, setTab] = useState(first)
  const soulRef = useRef<HTMLTextAreaElement>(null)
  return <DialogCard phoneTitle="What it does"
    phoneAction={<Button form={formId} type="submit" variant="ghost" className="phone:px-2 text-action" disabled={!bot.canEdit || updateBot.isPending}>Save</Button>}
    onClose={onClose} className="w-[560px] phone:gap-3 phone:px-4 phone:pt-0 phone:in-data-keyboard:gap-2 phone:in-data-keyboard:pb-2">
    <form id={formId} className="contents" onSubmit={(event) => {
      const field = formValues(event)
      const soul = field('soul')
      const patch = { ...field('summary').trim() !== bot.summary && { summary: field('summary').trim() }, ...field('instructions') !== bot.instructions && { instructions: field('instructions') }, ...soul !== soulOf(bot.soul) && { soul: soul.trim() === DEFAULT_SOUL ? '' : soul } }
      if (Object.keys(patch).length) updateBot.mutate(patch, { onSuccess: onClose })
      else onClose()
    }}>
      {!phone && <PageHeader as={DialogTitle} trailing={<DesktopNav onClick={onClose} />} title={<><Face bot={bot} size={36} />What it does</>} className="mb-0 w-full px-0 text-left" />}
      <Input autoFocus={!phone} className="phone:h-11 phone:shrink-0" name="summary" aria-label="What it does, in one line" maxLength={200} readOnly={!bot.canEdit} defaultValue={bot.summary} placeholder="One line, like: Fixes red builds on main." autoComplete="off" />
      <div className="flex shrink-0 flex-wrap items-center">
        <ToggleGroup className="phone:[&>button]:h-11" variant="segmented" aria-label="Edit" value={tab} onPick={(value) => setTab(value as 'instructions' | 'soul')}>
          <ToggleGroupItem value="instructions">Instructions</ToggleGroupItem>
          <ToggleGroupItem value="soul">Soul</ToggleGroupItem>
        </ToggleGroup>
        {tab === 'soul' && bot.canEdit && <Button type="button" variant="ghost" size="sm" className="ml-auto text-mute phone:px-1 phone:text-[13px]" onClick={() => { if (soulRef.current) soulRef.current.value = DEFAULT_SOUL }}>Reset to default</Button>}
      </div>
      <Textarea name="instructions" aria-label="Instructions" hidden={tab !== 'instructions'} maxLength={20000} readOnly={!bot.canEdit} defaultValue={bot.instructions} placeholder={`What does ${bot.name} do? Who does it answer, and what must it never do?`}
        className={BOX} />
      <Textarea ref={soulRef} name="soul" aria-label="Soul" hidden={tab !== 'soul'} maxLength={SOUL_MAX} readOnly={!bot.canEdit} defaultValue={soulOf(bot.soul)} className={BOX} />
      {tab === 'soul' && <p className="m-0 -mt-1 text-xs text-mute phone:in-data-keyboard:hidden">Who {bot.name} is and how it sounds, in every chat. It can change this itself when you ask; you'll see each change and can undo it.</p>}
      {updateBot.error && <p role="alert" className="m-0 text-xs text-fail">{updateBot.error.message}</p>}
      {!phone && <div className="flex shrink-0 items-center gap-2">
        <span className="ml-auto flex gap-2"><Button type="button" data-cancel variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!bot.canEdit || updateBot.isPending}>Save</Button></span>
      </div>}
    </form>
  </DialogCard>
}

const BOX = 'h-[min(320px,42dvh)] field-sizing-fixed resize-none overflow-y-auto rounded-lg font-sans text-sm phone:h-auto phone:flex-1 phone:min-h-20'
