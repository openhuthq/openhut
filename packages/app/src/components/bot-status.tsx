import type { Bot } from '@openhut/common/bots/bot.ts'
import { Status, type Tone } from '@/components/kit'
import { botState } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { useRetryApply } from '@/lib/queries/bots'
import { Feedback } from '@/components/feedback'

const STATES: Record<ReturnType<typeof botState>, [Tone, string]> = {
  running: ['on', 'Running'],
  starting: ['wait', 'Waking up'],
  asleep: ['off', 'Asleep'],
  not_answering: ['bad', 'Not answering'],
  no_seat: ['bad', 'Model not connected'],
  setup_failed: ['bad', 'Couldn’t start'],
}

export function toneOf(bot: Bot): Tone {
  return STATES[botState(bot)][0]
}

export function troubleOf(bot: Bot): string | undefined {
  const [tone, word] = STATES[botState(bot)]
  return tone === 'bad' ? word : undefined
}

export function RetryApply({ bot }: { bot: Bot }) {
  const retry = useRetryApply(bot.id)
  return <span className="inline-flex items-center gap-2" title={bot.applyError ?? undefined}>
    {retry.error ? <Feedback error message="Couldn’t retry. Check your connection and try again." /> : <Status tone="bad">Couldn’t apply your last change</Status>}
    <Button type="button" variant="ghost" size="sm" disabled={retry.isPending} onClick={() => retry.mutate()}>Retry</Button>
  </span>
}
