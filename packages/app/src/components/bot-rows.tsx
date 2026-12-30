import { ArrowRight01Icon, HistoryIcon, WebhookIcon } from '@hugeicons/core-free-icons'
import type { Routine } from '@openhut/common/routines/routine.ts'
import { Row, Rows } from '@/components/rows'
import { Status } from '@/components/status'
import { I } from '@/components/ui/icon'
import type { Webhook } from '@/db/webhooks'
import { ago } from '@/lib/format'
import { comingUp } from '@/lib/when'

const opens = <I icon={ArrowRight01Icon} size={14} className="hidden text-mute phone:block" />

export function RoutineRows({ routines, onOpen }: { routines: Routine[]; onOpen: (id: string) => void }) {
  const now = new Date()
  return <Rows>{routines.map((routine) => <div key={routine.id} data-item={`routines:${routine.id}`}>
    <Row icon={<I icon={HistoryIcon} size={20} className="text-hue-green" />} title={routine.name} note={whenNext({ routine, now })} onClick={() => onOpen(routine.id)}>
      {!routine.stopped && routine.last?.status === 'failed' && <Status tone="bad">Last run failed</Status>}{opens}
    </Row>
  </div>)}</Rows>
}

export function WebhookRows({ webhooks, onOpen }: { webhooks: Webhook[]; onOpen: (id: string) => void }) {
  return <Rows>{webhooks.map((webhook) => <div key={webhook.id} data-item={`webhooks:${webhook.id}`}>
    <Row icon={<I icon={WebhookIcon} size={20} className="text-hue-sky" />} title={webhook.name} note={webhook.lastAt ? `Called ${ago(webhook.lastAt)} ago` : 'Nothing received yet'} onClick={() => onOpen(webhook.id)}>
      {webhook.refusedAt && <Status tone="bad">Refused</Status>}{opens}
    </Row>
  </div>)}</Rows>
}

function whenNext({ routine, now }: { routine: Routine; now: Date }) {
  if (routine.stopped) return 'Stopped'
  if (routine.last?.status === 'open') return routine.last.waiting ? 'Waiting for you' : 'Running now'
  return comingUp({ routine, now })
}
