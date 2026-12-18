import { useState } from 'react'
import { Coins01Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { I } from '@/components/kit'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { SshDialog } from '@/components/ssh-dialog'
import { withBase } from '@/lib/base'
import { useCredits, useTopUpInterest } from '@/lib/cloud'
import { useAgents } from '@/lib/queries/agents'
import { useIsAdmin } from '@/lib/queries/people'

export function CreditAlert({ agent }: { agent: Agent }) {
  const credits = useCredits()
  const admin = useIsAdmin()
  if (agent.ssh || credits.data?.left !== 0) return null
  return <div className="mx-auto w-full max-w-[832px] shrink-0 px-8 pb-3 phone:px-3">
    <Alert variant="warning" className="flex flex-wrap items-center gap-3 px-3 py-2.5">
      <I icon={Coins01Icon} size={20} />
      <div className="min-w-0 flex-1 basis-44">
        <strong className="font-medium">Out of compute credits</strong>
        <p className="m-0 text-[13px]">This Cloud computer is paused. <a href={withBase('/settings/billing')} className="underline underline-offset-2">View billing</a></p>
      </div>
      {admin ? <ConnectComputer agent={agent} /> : <span>Ask an admin to connect a VPS.</span>}
    </Alert>
  </div>
}

function ConnectComputer({ agent }: { agent: Agent }) {
  const [editing, setEditing] = useState(false)
  return <>
    <Button type="button" size="sm" className="phone:w-full" onClick={() => setEditing(true)}>Connect your VPS</Button>
    {editing && <SshDialog agent={agent} onClose={() => setEditing(false)} />}
  </>
}

function ChooseComputer() {
  const agents = useAgents()
  const [id, setId] = useState('')
  const hosted = agents.data?.filter((agent) => !agent.ssh) ?? []
  const selected = hosted.find((agent) => agent.id === id) ?? hosted[0]
  if (!selected) return null
  return <>
    {hosted.length > 1 && <select aria-label="Agent to connect" className="h-8 max-w-48 rounded-lg border border-hair bg-card px-2 text-sm text-ink phone:h-11 phone:w-full phone:max-w-none" value={selected.id} onChange={(event) => setId(event.target.value)}>
      {hosted.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
    </select>}
    <ConnectComputer agent={selected} />
  </>
}

export function CreditActions({ agent }: { agent?: Agent }) {
  const admin = useIsAdmin()
  const interest = useTopUpInterest()
  return <div className="flex flex-col gap-2.5">
    <p className="m-0 text-sm text-body">{admin ? 'Connect a VPS over SSH to run commands without using Cloud credits. Browser access requires Cloud.' : 'Ask a team admin to connect a VPS to run commands without Cloud credits.'}</p>
    <div className="flex w-full flex-wrap items-center gap-2">
      {admin && (agent ? <ConnectComputer agent={agent} /> : <ChooseComputer />)}
      {!interest.isSuccess && <Button type="button" size="sm" variant="secondary" className="phone:w-full" disabled={interest.isPending} onClick={() => interest.mutate()}>
        {interest.isPending ? 'Sending…' : 'Top up credits'} <span className="text-xs text-mute">Preview</span>
      </Button>}
    </div>
    <p role="status" className="m-0 w-full text-[13px] text-mute">{interest.isSuccess
      ? 'Top-ups aren’t available yet. We recorded your interest. You weren’t charged.'
      : interest.isError ? 'We couldn’t record your interest. Try again or email mo@openhut.dev.'
      : 'The top-up preview tells OpenHut you’re interested. No payment is taken.'}</p>
  </div>
}
