import { PHONE, useMedia } from '@/lib/media'
import { afterPageChange } from '@/components/push-list'
import { useRef, useState, type ReactNode } from 'react'
import { Delete02Icon, Note01Icon, PlusSignIcon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Memory } from '@openhut/common/agents/memory.ts'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { CopyButton } from '@/components/copy-button'
import { SceneLoading } from '@/components/empty-art'
import { EmptyState } from '@/components/empty-state'
import { ErrorNote } from '@/components/error-note'
import { I, PILL } from '@/components/kit'
import { useMemory, useUpdateMemory } from '@/features/agents/api/memory'
import type { Crumb } from '@/features/agents/components/skills-dialog'
import { formValues } from '@/lib/form'
import { Feedback } from '@/components/feedback'
import { cn } from '@/lib/utils'

export function MemoryEditor({ agent, head }: { agent: Agent; head: (crumb?: Crumb, action?: ReactNode, count?: string) => ReactNode }) {
  const memory = useMemory(agent.id)
  return <>
    {!memory.data && head()}
    <ErrorNote message={memory.error?.message} />
    {!memory.data && !memory.error && <SceneLoading />}
    {memory.data && <Entries agent={agent} memory={memory.data} head={head} />}
  </>
}

function Entries({ agent, memory, head }: { agent: Agent; memory: Memory; head: (crumb?: Crumb, action?: ReactNode, count?: string) => ReactNode }) {
  const phone = useMedia(PHONE)
  const update = useUpdateMemory(agent.id)
  const [picked, setPicked] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState(false)
  const { entries } = memory
  const selected = adding || picked === null ? undefined : entries[picked]
  const add = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const top = useRef(0)
  const back = () => {
    update.reset()
    setPicked(null)
    setAdding(false)
    setRemoving(false)
    afterPageChange(() => {
      if (list.current) list.current.scrollTop = top.current
      const row = picked === null ? null : list.current?.children[picked]
      const target = row instanceof HTMLElement ? row : add.current
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'nearest' })
    })
  }
  const save = ({ list, done }: { list: string[]; done: () => void }) => update.mutate({ entries: list }, { onSuccess: done })
  if (adding) return <form className="flex min-h-0 flex-1 flex-col pr-8 phone:pr-0" onSubmit={(event) => save({ list: [...entries, formValues(event)('text')], done: back })}>
    {head({ label: 'New', onBack: back, action: <Button type="submit" variant="ghost" className="phone:px-2 text-action" disabled={update.isPending}>Save</Button> })}
    <Textarea name="text" className="min-h-[160px] phone:min-h-12 phone:field-sizing-fixed phone:overflow-y-auto flex-1 resize-none text-sm" aria-label="New memory" required autoFocus={!phone} placeholder={`What should ${agent.name} remember?`} />
    <Feedback error={update.error} message="Couldn’t save this memory. Check the text and try again." />
    {!phone && <Foot><span className="ml-auto flex gap-2"><Button type="button" data-cancel variant="secondary" onClick={back}>Cancel</Button><Button type="submit" disabled={update.isPending}>Save</Button></span></Foot>}
  </form>
  if (selected !== undefined && picked !== null) return <form key={`${picked}:${selected}`} className="flex min-h-0 flex-1 flex-col pr-8 phone:pr-0"
    onSubmit={(event) => save({ list: entries.map((each, j) => j === picked ? formValues(event)('text') : each), done: back })}>
    {head({ label: 'Memory', onBack: back })}
    <Textarea name="text" className="min-h-[160px] phone:min-h-12 phone:field-sizing-fixed phone:overflow-y-auto flex-1 resize-none text-sm" aria-label="Memory" required readOnly={!agent.canEdit} defaultValue={selected} />
    <Feedback error={update.error} message="Couldn’t update memory. Check the entry and try again." />
    {agent.canEdit && <Foot>
      {removing
        ? <><span className="text-[13px] phone:basis-full">{agent.name} forgets it for good.</span>
          <Button type="button" variant="destructive" size="sm" disabled={update.isPending} onClick={() => save({ list: entries.filter((_, j) => j !== picked), done: back })}>Remove</Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => setRemoving(false)}>Cancel</Button></>
        : <Button type="button" variant="destructive" onClick={() => setRemoving(true)}><I icon={Delete02Icon} size={14} />Remove</Button>}
      {(!phone || !removing) && <span className="ml-auto flex gap-2"><Button type="reset" onClick={() => update.reset()} variant="secondary">Discard</Button><Button type="submit" disabled={update.isPending}>Save</Button></span>}
    </Foot>}
  </form>
  return <>
    {head(undefined, <>
      {entries.length > 0 && <CopyButton text={entries.map((entry) => `- ${entry}`).join('\n')} label="Copy" plain={phone} variant="ghost" className={cn(PILL, 'phone:px-1')} />}
      {agent.canEdit && <Button type="button" className={cn(PILL, 'gap-1 phone:px-2')} ref={add} onClick={() => { top.current = list.current?.scrollTop ?? 0; setAdding(true); setRemoving(false) }}><I icon={PlusSignIcon} size={14} />Add</Button>}
    </>, entries.length ? `${memory.used.toLocaleString('en')} of ${memory.limit.toLocaleString('en')} characters` : undefined)}
    {!entries.length && <EmptyState art="memory" title="Nothing saved yet" line={`${agent.name} saves what it learns about you and your work here.`} />}
    {entries.length > 0 && <div ref={list} className="no-scrollbar -ml-2.5 flex min-h-0 flex-1 flex-col overflow-y-auto pr-8 phone:pr-0">
      {entries.map((text, index) => <Button key={`${index}:${text}`} type="button" variant="bare" onClick={() => { top.current = list.current?.scrollTop ?? 0; setPicked(index) }}
        className="flex h-[42px] phone:h-12 w-full shrink-0 items-center gap-3 rounded-md px-2.5 text-left text-sm text-ink hover:bg-hover">
        <I icon={Note01Icon} size={15} className="shrink-0 text-mute" /><span className="min-w-0 truncate">{text}</span>
      </Button>)}
    </div>}
  </>
}

function Foot({ children }: { children: ReactNode }) {
  return <div className="mt-3 flex items-center gap-2 phone:flex-wrap phone:pb-2 phone:[&_button]:px-2">{children}</div>
}
