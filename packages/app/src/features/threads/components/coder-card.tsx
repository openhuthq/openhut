import { useState, type ComponentType } from 'react'
import { useMutation } from '@tanstack/react-query'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import * as z from 'zod/mini'
import { coderName, type CoderRun } from '@openhut/common/threads/coder.ts'
import { Glyph } from '@/components/glyph'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { request } from '@/lib/api-client'
import { toastError } from '@/lib/toast'
import { cn } from '@/lib/utils'

const GLYPH = { claude: 'anthropic', codex: 'openai' } as const
const STATE = { working: 'Working', paused: 'Paused', done: 'Finished', failed: 'Stopped' } as const
const DOT = { working: 'bg-[#d97757] animate-pulse', paused: 'bg-mute-2', done: 'bg-pass', failed: 'bg-fail' } as const
const SAID = z.object({ said: z.string() })

type Page = ComponentType<{ agentId: string; threadId: string; data: unknown }>

export function CoderCard({ run, agentId, threadId, Page }: { run: CoderRun; agentId: string; threadId: string; Page: Page }) {
  const [open, setOpen] = useState(false)
  const working = run.status === 'working'
  const paused = run.status === 'paused'
  const act = useMutation({ mutationFn: (verb: 'stop' | 'resume') => request({ schema: SAID, of: agentId, method: 'POST', path: `/api/delegate/${run.id}/${verb}` }), onError: toastError })
  const added = run.files.reduce((sum, file) => sum + file.added, 0)
  const removed = run.files.reduce((sum, file) => sum + file.removed, 0)
  const at = run.steps.map((step) => step.done).lastIndexOf(false)
  const now = run.steps[at]
  const recent = run.steps.slice(0, at === -1 ? undefined : at).slice(-3)
  const done = run.plan.filter((item) => item.state === 'done').length
  return <Collapsible open={open} onOpenChange={setOpen} className="flex w-full flex-col gap-3 rounded-lg border-[0.5px] border-hair bg-card px-4 py-3.5 text-sm">
    <CollapsibleTrigger className="flex min-w-0 cursor-pointer items-center gap-3 border-0 bg-transparent p-0 text-left font-[inherit] text-sm">
      <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg border-[0.5px] border-hair', run.coder === 'claude' && '[&_path]:fill-[#d97757]!')}><Glyph name={GLYPH[run.coder]} size={18} /></span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium text-ink">{coderName(run.coder)}</span>
        <span className="truncate text-[13px] text-mute">{run.title}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5 text-[13px] text-mute"><span className={cn('size-1.5 rounded-full', DOT[run.status])} />{working || paused ? `${STATE[run.status]} · ${minutes(run.ms)}` : `${STATE[run.status]} in ${minutes(run.ms)}`}</span>
    </CollapsibleTrigger>
    {run.plan.length > 0 && <div className="flex flex-col gap-1.5">
      <div className="flex gap-1">{run.plan.map((item, index) => <span key={index} className={cn('h-1 flex-1 rounded-full', item.state === 'done' ? 'bg-pass' : item.state === 'doing' && working ? 'animate-pulse bg-[#d97757]' : item.state === 'doing' && paused ? 'bg-mute-2' : 'bg-soft')} />)}</div>
      <div className="flex justify-between text-[12px] text-mute">
        <span>{working ? `Step ${Math.min(done + 1, run.plan.length)} of ${run.plan.length}` : paused ? `Stopped at step ${Math.min(done + 1, run.plan.length)} of ${run.plan.length}` : `${done} of ${run.plan.length} done`}</span>
        {run.files.length > 0 && <span>{run.files.length} {run.files.length === 1 ? 'file' : 'files'}{added + removed > 0 && <> <Lines added={added} removed={removed} /></>}</span>}
      </div>
    </div>}
    {run.plan.length > 0 && (working || open) && <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
      {run.plan.map((item, index) => <li key={index} className={cn('flex items-center gap-2', item.state === 'doing' ? 'font-medium text-ink' : 'text-mute')}><Mark state={item.state} />{item.text}</li>)}
    </ul>}
    {working && now && !open && <div className="flex flex-col gap-1 rounded-lg bg-soft px-3 py-2.5">
      <span className="truncate text-ink"><span className="shimmer">{now.text}</span></span>
      {recent.map((step, index) => <span key={index} className="truncate font-mono text-[12px] text-mute">› {step.text}</span>)}
    </div>}
    {(open || !working) && run.text && <div className="msg-t compact"><Markdown remarkPlugins={[remarkGfm]}>{run.text}</Markdown></div>}
    {open && run.steps.length > 0 && <ul className="m-0 flex list-none flex-col gap-1 p-0 text-body">
      {run.steps.map((step, index) => <li key={index} className="flex items-center gap-2"><Mark state={step.done ? 'done' : 'doing'} /><span className="truncate">{step.text}</span></li>)}
    </ul>}
    {!working && run.files.length > 0 && <div className="flex flex-wrap gap-1.5">
      {run.files.map((file) => <span key={file.path} className="rounded-md bg-soft px-2 py-0.5 text-[13px]">{file.path.split('/').at(-1)}{file.added + file.removed > 0 && <> <Lines added={file.added} removed={file.removed} /></>}</span>)}
    </div>}
    {run.made?.map((page) => <Page key={page.id} agentId={agentId} threadId={threadId} data={page} />)}
    {working && <Button variant="outline" size="sm" className="self-start" disabled={act.isPending} onClick={() => act.mutate('stop')}>Stop</Button>}
    {paused && <Button size="sm" className="self-start" disabled={act.isPending} onClick={() => act.mutate('resume')}>Resume</Button>}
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
