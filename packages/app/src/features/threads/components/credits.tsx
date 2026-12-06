import { useState } from 'react'
import { Cancel01Icon, Coins01Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Button, buttonVariants } from '@/components/ui/button'
import { I, ICON_BUTTON } from '@/components/kit'
import { agentPath } from '@/config/paths'
import { billingUrl, useCloud, useCreditsOut } from '@/lib/cloud'
import { creditsState, dollars } from '@/lib/credits'
import { useCloudUrl } from '@/lib/queries/setup'
import { navigate } from '@/lib/router'
import { cn } from '@/lib/utils'

const DISMISSED = 'openhut.low-credits.'

export function useCreditsCard({ agent, threadId }: { agent: Agent; threadId: string }) {
  const cloudUrl = useCloudUrl()
  const balance = useCloud().data?.balance
  const refused = useCreditsOut()
  const [dismissed, setDismissed] = useState(() => seen(threadId))
  const state = creditsState({ balance, model: agent.model, refused })
  if (!cloudUrl || !state || (state === 'low' && dismissed)) return null
  const dismiss = () => { remember(threadId); setDismissed(true) }
  return <CreditsCard agent={agent} cloudUrl={cloudUrl} out={state === 'out'} balance={balance ?? 0} onDismiss={dismiss} />
}

function CreditsCard({ agent, cloudUrl, out, balance, onDismiss }: { agent: Agent; cloudUrl: string; out: boolean; balance: number; onDismiss: () => void }) {
  return <div role="status" className="mx-auto mb-2.5 flex max-w-[680px] items-center gap-2.5 rounded-xl border border-hair bg-card py-2 pr-2 pl-3.5 text-[13.5px]/[20px] text-body phone:flex-wrap">
    <I icon={Coins01Icon} size={16} className="shrink-0 text-hue-amber" />
    <span className="min-w-0 flex-1">{out
      ? <><b className="font-medium text-ink">Out of credits.</b> {agent.name} runs on an OpenHut model.</>
      : <><b className="font-medium text-ink">Credits are low:</b> {dollars(balance)} left.</>}</span>
    <span className="flex shrink-0 items-center gap-1.5">
      {out && <Button type="button" variant="secondary" size="sm" onClick={() => navigate(agentPath({ agentId: agent.id, dialog: 'setup', detail: 'general' }))}>Use Claude</Button>}
      <a href={billingUrl(cloudUrl)} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>Billing</a>
      {!out && <Button type="button" variant="bare" className={cn(ICON_BUTTON)} aria-label="Dismiss" title="Dismiss" onClick={onDismiss}><I icon={Cancel01Icon} size={14} /></Button>}
    </span>
  </div>
}

function seen(threadId: string): boolean {
  try { return localStorage.getItem(DISMISSED + threadId) === '1' } catch { return false }
}

function remember(threadId: string) {
  try { localStorage.setItem(DISMISSED + threadId, '1') } catch { return }
}
