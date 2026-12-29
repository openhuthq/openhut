import { useState } from 'react'
import { ConfirmDialog } from '@/components/confirm-button'
import { Coins01Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { I } from '@/components/ui/icon'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { withBase } from '@/lib/base'
import { useCredits, useTopUpInterest } from '@/lib/cloud'
import { useIsAdmin } from '@/db/people'
import { navigate } from '@/lib/router'
import { botState } from '@/components/status-badge'

export function CreditAlert({ bot }: { bot: Bot }) {
  const credits = useCredits()
  const admin = useIsAdmin()
  if (bot.computer || credits.data?.left !== 0) return null
  if (credits.data.granted === 0) return botState(bot) === 'no_seat' ? null : <p className="mx-auto m-0 w-full max-w-[832px] shrink-0 px-8 pb-3 text-caption text-mute phone:px-3">
    {bot.name} can chat now. To run code or browse, {admin ? <a href={withBase('/settings/computers')} className="underline underline-offset-2 hover:text-ink">connect a computer</a> : 'ask an admin to connect a computer'}.
  </p>
  return <div className="mx-auto w-full max-w-[832px] shrink-0 px-8 pb-3 phone:px-3">
    <Alert variant="warning" className="flex flex-wrap items-center gap-3 px-3 py-2.5">
      <I icon={Coins01Icon} size={20} />
      <div className="min-w-0 flex-1 basis-44">
        <strong className="font-medium">Out of compute credits</strong>
        <p className="m-0 text-caption">{bot.name} is paused. <a href={withBase('/settings/billing')} className="underline underline-offset-2">View billing</a></p>
      </div>
      {admin ? <MoveButton /> : <span>Ask an admin to move it to your own computer.</span>}
    </Alert>
  </div>
}

function MoveButton() {
  return <Button size="sm" variant="secondary" className="phone:w-full" onClick={() => navigate('/settings/computers')}>Move to a computer</Button>
}

export function CreditActions({ move = true }: { move?: boolean }) {
  const admin = useIsAdmin()
  const interest = useTopUpInterest()
  const [open, setOpen] = useState(false)
  return <div className="flex flex-wrap items-center gap-2">
    {move && admin && <MoveButton />}
    {interest.isSuccess
      ? <p role="status" className="m-0 max-w-72 text-caption text-mute">We recorded your interest. You weren’t charged.</p>
      : <Button size="sm" className="phone:w-full" onClick={() => setOpen(true)}>Top up credits</Button>}
    <ConfirmDialog safe open={open} onOpenChange={setOpen} question="Top up credits"
      detail="Top-ups aren’t available yet. You can let us know you’re interested. You won’t be charged and your balance will stay the same."
      action="I’m interested" failure="We couldn’t record your interest. Try again." onConfirm={() => interest.mutateAsync()} />
  </div>
}
