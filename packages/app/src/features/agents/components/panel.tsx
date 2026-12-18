import { PageHeader, DesktopNav } from '@/components/page-header'
import { PHONE, useMedia } from '@/lib/media'
import { useId, useRef, useState } from 'react'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Button } from '@/components/ui/button'
import { DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { DialogCard } from '@/components/kit'
import { useUpdateAgent } from '@/lib/queries/agents'
import { Face } from '@/components/agent-face'
import { useGitHubFace } from '@/features/agents/github-face'
import { formValues } from '@/lib/form'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { DEFAULT_SOUL, SOUL_MAX, soulOf } from '@openhut/common/agents/soul.ts'

export function SyncFace({ agent }: { agent: Agent }) {
  useGitHubFace(agent)
  return null
}

export function DoesDialog({ agent, tab: first = 'instructions', onClose }: { agent: Agent; tab?: 'instructions' | 'soul'; onClose: () => void }) {
  const phone = useMedia(PHONE)
  const formId = useId()
  const updateAgent = useUpdateAgent(agent.id)
  const [tab, setTab] = useState(first)
  const soulRef = useRef<HTMLTextAreaElement>(null)
  return <DialogCard phoneTitle="What it does"
    phoneAction={<Button form={formId} type="submit" variant="ghost" className="phone:px-2 text-action" disabled={!agent.canEdit || updateAgent.isPending}>Save</Button>}
    onClose={onClose} className="w-[560px] phone:gap-3 phone:px-4 phone:pt-0 phone:in-data-keyboard:gap-2 phone:in-data-keyboard:pb-2">
    <form id={formId} className="contents" onSubmit={(event) => {
      const field = formValues(event)
      const soul = field('soul')
      const patch = { ...field('summary').trim() !== agent.summary && { summary: field('summary').trim() }, ...field('instructions') !== agent.instructions && { instructions: field('instructions') }, ...soul !== soulOf(agent.soul) && { soul: soul.trim() === DEFAULT_SOUL ? '' : soul } }
      if (Object.keys(patch).length) updateAgent.mutate(patch, { onSuccess: onClose })
      else onClose()
    }}>
      {!phone && <PageHeader as={DialogTitle} trailing={<DesktopNav onClick={onClose} />} title={<><Face agent={agent} size={36} />What it does</>} className="mb-0 w-full px-0 text-left" />}
      <Input autoFocus={!phone} className="phone:h-11 phone:shrink-0" name="summary" aria-label="What it does, in one line" maxLength={200} readOnly={!agent.canEdit} defaultValue={agent.summary} placeholder="One line, like: Fixes red builds on main." autoComplete="off" />
      <div className="flex shrink-0 flex-wrap items-center">
        <ToggleGroup className="phone:[&>button]:h-11" variant="segmented" aria-label="Edit" value={tab} onPick={(value) => setTab(value as 'instructions' | 'soul')}>
          <ToggleGroupItem value="instructions">Instructions</ToggleGroupItem>
          <ToggleGroupItem value="soul">Soul</ToggleGroupItem>
        </ToggleGroup>
        {tab === 'soul' && agent.canEdit && <Button type="button" variant="ghost" size="sm" className="ml-auto text-mute phone:px-1 phone:text-[13px]" onClick={() => { if (soulRef.current) soulRef.current.value = DEFAULT_SOUL }}>Reset to default</Button>}
      </div>
      <Textarea name="instructions" aria-label="Instructions" hidden={tab !== 'instructions'} maxLength={20000} readOnly={!agent.canEdit} defaultValue={agent.instructions} placeholder={`What does ${agent.name} do? Who does it answer, and what must it never do?`}
        className={BOX} />
      <Textarea ref={soulRef} name="soul" aria-label="Soul" hidden={tab !== 'soul'} maxLength={SOUL_MAX} readOnly={!agent.canEdit} defaultValue={soulOf(agent.soul)} className={BOX} />
      {tab === 'soul' && <p className="m-0 -mt-1 text-xs text-mute phone:in-data-keyboard:hidden">Who {agent.name} is and how it sounds, in every chat. It can change this itself when you ask; you'll see each change and can undo it.</p>}
      {updateAgent.error && <p role="alert" className="m-0 text-xs text-fail">{updateAgent.error.message}</p>}
      {!phone && <div className="flex shrink-0 items-center gap-2">
        <span className="ml-auto flex gap-2"><Button type="button" data-cancel variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!agent.canEdit || updateAgent.isPending}>Save</Button></span>
      </div>}
    </form>
  </DialogCard>
}

const BOX = 'h-[min(320px,42dvh)] field-sizing-fixed resize-none overflow-y-auto rounded-lg font-sans text-sm phone:h-auto phone:flex-1 phone:min-h-20'
