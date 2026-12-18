import { Coins01Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { I } from '@/components/kit'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { withBase } from '@/lib/base'
import { useCredits, useTopUpInterest } from '@/lib/cloud'
import { useIsAdmin } from '@/lib/queries/people'
import { navigate } from '@/lib/router'

export function CreditAlert({ agent }: { agent: Agent }) {
  const credits = useCredits()
  const admin = useIsAdmin()
  if (agent.computer || credits.data?.left !== 0) return null
  return <div className="mx-auto w-full max-w-[832px] shrink-0 px-8 pb-3 phone:px-3">
    <Alert variant="warning" className="flex flex-wrap items-center gap-3 px-3 py-2.5">
      <I icon={Coins01Icon} size={20} />
      <div className="min-w-0 flex-1 basis-44">
        <strong className="font-medium">Out of compute credits</strong>
        <p className="m-0 text-[13px]">{agent.name} is paused. <a href={withBase('/settings/usage')} className="underline underline-offset-2">View usage</a></p>
      </div>
      {admin ? <MoveButton /> : <span>Ask an admin to move it to your own computer.</span>}
    </Alert>
  </div>
}

function MoveButton() {
  return <Button type="button" size="sm" variant="secondary" className="phone:w-full" onClick={() => navigate('/settings/computers')}>Move to a computer</Button>
}

export function CreditActions({ move = true }: { move?: boolean }) {
  const admin = useIsAdmin()
  const interest = useTopUpInterest()
  return <div className="flex flex-wrap items-center gap-2">
    {move && admin && <MoveButton />}
    {interest.isSuccess
      ? <p role="status" className="m-0 max-w-72 text-[13px] text-mute">Top-ups aren’t available yet. We recorded your interest. You weren’t charged.</p>
      : <Button type="button" size="sm" variant="secondary" className="phone:w-full" disabled={interest.isPending} onClick={() => interest.mutate()}>
        {interest.isPending ? 'Sending…' : 'Top up credits'} <span className="text-xs text-mute">Preview</span>
      </Button>}
    {interest.isError && <p role="alert" className="m-0 w-full text-[13px] text-fail">We couldn’t record your interest. Try again or email mo@openhut.dev.</p>}
  </div>
}
