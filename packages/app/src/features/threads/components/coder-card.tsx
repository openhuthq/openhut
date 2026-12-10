import { useState } from 'react'
import { coderName, type CoderRun } from '@openhut/common/threads/coder.ts'
import { Glyph } from '@/components/glyph'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'

const GLYPH = { claude: 'anthropic', codex: 'openai' } as const
const STATE = { working: 'Working', done: 'Finished', failed: 'Stopped' } as const

export function CoderCard({ run }: { run: CoderRun }) {
  const [open, setOpen] = useState(false)
  const working = run.status === 'working'
  const added = run.files.reduce((sum, file) => sum + file.added, 0)
  const removed = run.files.reduce((sum, file) => sum + file.removed, 0)
  const now = [...run.steps].reverse().find((step) => !step.done)
  return <Collapsible open={open} onOpenChange={setOpen} className="flex flex-col gap-2.5 rounded-lg border-[0.5px] border-hair bg-card px-3.5 py-3 text-sm">
    <CollapsibleTrigger className="flex min-w-0 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left font-[inherit] text-sm">
      <span className={cn('grid size-5 shrink-0 place-items-center', run.coder === 'claude' && '[&_path]:fill-[#d97757]!')}><Glyph name={GLYPH[run.coder]} size={16} /></span>
      <span className="shrink-0 font-medium text-ink">{coderName(run.coder)}</span>
      <span className="min-w-0 truncate text-mute">· {working ? `Working · ${minutes(run.ms)}` : `${STATE[run.status]} in ${minutes(run.ms)}`} · {run.title}</span>
      {run.files.length > 0 && <span className="ml-auto shrink-0 text-[13px] text-mute">{run.files.length} {run.files.length === 1 ? 'file' : 'files'} <Lines added={added} removed={removed} /></span>}
    </CollapsibleTrigger>
    {run.plan.length > 0 && <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
      {run.plan.map((item, index) => <li key={index} className={cn('flex items-center gap-2', item.state === 'doing' ? 'text-ink' : 'text-mute')}><Mark state={item.state} />{item.text}</li>)}
    </ul>}
    {working && now && !open && <span className="truncate pl-[22px] text-[13px] text-mute"><span className="shimmer">{now.text}</span></span>}
    {(open || !working) && run.text && <p className="m-0 whitespace-pre-line text-body">{run.text}</p>}
    {open && run.steps.length > 0 && <ul className="m-0 flex list-none flex-col gap-1 p-0 text-body">
      {run.steps.map((step, index) => <li key={index} className="flex items-center gap-2"><Mark state={step.done ? 'done' : 'doing'} /><span className="truncate">{step.text}</span></li>)}
    </ul>}
    {!working && run.files.length > 0 && <div className="flex flex-wrap gap-1.5">
      {run.files.map((file) => <span key={file.path} className="rounded-md bg-soft px-2 py-0.5 text-[13px]">{file.path.split('/').at(-1)}{file.added + file.removed > 0 && <> <Lines added={file.added} removed={file.removed} /></>}</span>)}
    </div>}
  </Collapsible>
}

function Lines({ added, removed }: { added: number; removed: number }) {
  return <><span className="text-pass">+{added}</span>{removed > 0 && <> <span className="text-fail">−{removed}</span></>}</>
}

function Mark({ state }: { state: 'done' | 'doing' | 'todo' }) {
  if (state === 'done') return <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className="shrink-0"><circle cx="7" cy="7" r="6" className="fill-pass" /><path d="M4.2 7.2l1.9 1.8 3.7-3.8" className="stroke-canvas" strokeWidth="1.6" fill="none" strokeLinecap="round" /></svg>
  return <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className="shrink-0"><circle cx="7" cy="7" r="5.5" className={state === 'doing' ? 'stroke-ink' : 'stroke-mute-2'} strokeWidth="1.5" fill="none" strokeDasharray={state === 'doing' ? '3 2.5' : undefined} /></svg>
}

function minutes(ms: number): string {
  const total = Math.max(1, Math.round(ms / 60_000))
  return total < 60 ? `${total}m` : `${Math.floor(total / 60)}h ${total % 60}m`
}
