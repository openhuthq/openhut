import { ArrowDataTransferHorizontalIcon, CheckmarkCircle02Icon, Coins01Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/error-note'
import { I } from '@/components/kit'
import { agentPath } from '@/config/paths'
import type { AskExtra } from '@/lib/asks'
import { useCloud } from '@/lib/cloud'
import { dollars } from '@/lib/credits'
import { useAnswer } from '@/lib/queries/asks'
import { navigate } from '@/lib/router'
import { cn } from '@/lib/utils'

const NOTICE = 'flex w-full max-w-[560px] min-w-0 gap-3 rounded-xl border border-hair bg-card text-[13.5px]/[20px] text-body'
const COIN = 'grid shrink-0 place-items-center rounded-[9px] bg-[color-mix(in_oklch,var(--hue-amber)_16%,transparent)] text-hue-amber'

const CreditsAsk: AskExtra = ({ agent, ask }) => {
  const answer = useAnswer(agent.id)
  const balance = useCloud().data?.balance
  if (ask.status !== 'open') return <div data-ask-answered className={cn(NOTICE, 'items-center px-3.5 py-2.5')}>
    <span className={cn(COIN, 'size-6 rounded-md')}><I icon={Coins01Icon} size={14} /></span>
    <span className="min-w-0 flex-1 truncate text-ink">{ask.status === 'done' ? 'Using OpenHut credits in this thread' : 'Not using OpenHut credits'}</span>
    {ask.status === 'done' && <I icon={CheckmarkCircle02Icon} size={15} className="shrink-0 text-hue-green" />}
  </div>
  const model = agent.modelName ? `${agent.name} runs on ${agent.modelName}.` : `No plan or team key covers ${agent.name}’s model.`
  return <div role="group" aria-label={ask.title} className={cn(NOTICE, 'p-3 pl-3.5 in-data-inbox-body:border-0 in-data-inbox-body:bg-transparent in-data-inbox-body:p-0 in-data-inbox-body:pl-[38px]')}>
    <span className={cn(COIN, 'size-8 in-data-inbox-body:hidden')}><I icon={Coins01Icon} size={18} /></span>
    <div className="flex min-w-0 flex-1 flex-col gap-2.5">
      <div className="pt-px">
        <p className="m-0 font-medium text-ink in-data-inbox-body:hidden">Use OpenHut credits?</p>
        <p className="m-0">{model}{balance !== undefined && ` You have ${dollars(balance)} left.`}</p>
      </div>
      <ErrorNote message={answer.error?.message} />
      <div className="flex flex-wrap items-center gap-1.5">
        <Button type="button" variant="primary" size="sm" className="gap-1.5" disabled={answer.isPending} onClick={() => answer.mutate({ id: ask.id, verb: 'approvals', body: {}, said: 'Use credits' })}><I icon={Coins01Icon} size={15} />Use credits</Button>
        {agent.canEdit && <Button type="button" variant="secondary" size="sm" className="gap-1.5" onClick={() => navigate(agentPath({ agentId: agent.id, dialog: 'setup', detail: 'general' }))}><I icon={ArrowDataTransferHorizontalIcon} size={15} />Switch model</Button>}
        <Button type="button" variant="ghost" size="sm" className="ml-auto text-body" disabled={answer.isPending} onClick={() => answer.mutate({ id: ask.id, verb: 'declines', body: {} })}>Not now</Button>
      </div>
    </div>
  </div>
}

export const cards = { use_credits: CreditsAsk }
