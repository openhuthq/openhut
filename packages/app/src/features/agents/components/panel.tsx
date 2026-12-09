import { useRef, useState, type ReactNode } from 'react'
import { Settings02Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { DialogCard, I, TINY_ICON } from '@/components/kit'
import { agentPath } from '@/config/paths'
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

export function AgentActions({ agent, threads }: { agent: Agent; threads?: ReactNode }) {
  return <>
    {threads}
    <Tooltip label="Setup"><a href={agentPath({ agentId: agent.id, dialog: 'setup' })} aria-label={`Set up ${agent.name}`} className={TINY_ICON}><I icon={Settings02Icon} size={16} /></a></Tooltip>
  </>
}

export function DoesDialog({ agent, tab: first = 'instructions', onClose }: { agent: Agent; tab?: 'instructions' | 'soul'; onClose: () => void }) {
  const updateAgent = useUpdateAgent(agent.id)
  const [tab, setTab] = useState(first)
  const soulRef = useRef<HTMLTextAreaElement>(null)
  return <DialogCard onClose={onClose} className="w-[560px]">
    <form className="contents" onSubmit={(event) => {
      const field = formValues(event)
      const soul = field('soul')
      const patch = { ...field('summary').trim() !== agent.summary && { summary: field('summary').trim() }, ...field('instructions') !== agent.instructions && { instructions: field('instructions') }, ...soul !== soulOf(agent.soul) && { soul } }
      if (Object.keys(patch).length) updateAgent.mutate(patch, { onSuccess: onClose })
      else onClose()
    }}>
      <div className="flex items-center gap-3"><Face agent={agent} size={40} /><DialogTitle className="text-base font-semibold">What it does</DialogTitle></div>
      <Input autoFocus name="summary" aria-label="What it does, in one line" maxLength={200} readOnly={!agent.canEdit} defaultValue={agent.summary} placeholder="One line, like: Fixes red builds on main." autoComplete="off" />
      <div className="flex items-center">
        <ToggleGroup variant="segmented" aria-label="Edit" value={tab} onPick={(value) => setTab(value as 'instructions' | 'soul')}>
          <ToggleGroupItem value="instructions">Instructions</ToggleGroupItem>
          <ToggleGroupItem value="soul">Soul</ToggleGroupItem>
        </ToggleGroup>
        {tab === 'soul' && agent.canEdit && <Button type="button" variant="ghost" size="sm" className="ml-auto text-mute" onClick={() => { if (soulRef.current) soulRef.current.value = DEFAULT_SOUL }}>Reset to default</Button>}
      </div>
      <Textarea name="instructions" aria-label="Instructions" hidden={tab !== 'instructions'} maxLength={20000} readOnly={!agent.canEdit} defaultValue={agent.instructions} rows={9} placeholder={`What does ${agent.name} do? Who does it answer, and what must it never do?`}
        className="min-h-[220px] rounded-lg font-sans text-sm" />
      <Textarea ref={soulRef} name="soul" aria-label="Soul" hidden={tab !== 'soul'} maxLength={SOUL_MAX} readOnly={!agent.canEdit} defaultValue={soulOf(agent.soul)} rows={12}
        className="min-h-[280px] rounded-lg font-sans text-sm" />
      {tab === 'soul' && <p className="m-0 -mt-1 text-xs text-mute">Who {agent.name} is and how it sounds, in every chat. It can change this itself when you ask; you'll see each change and can undo it.</p>}
      {updateAgent.error && <p role="alert" className="m-0 text-xs text-fail">{updateAgent.error.message}</p>}
      <div className="flex items-center gap-2">
        <span className="ml-auto flex gap-2"><Button type="button" data-cancel variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!agent.canEdit || updateAgent.isPending}>Save</Button></span>
      </div>
    </form>
  </DialogCard>
}
