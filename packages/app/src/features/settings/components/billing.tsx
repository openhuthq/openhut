import { Coins01Icon } from '@hugeicons/core-free-icons'
import { ErrorNote } from '@/components/error-note'
import { I, Row, Rows } from '@/components/kit'
import { useCredits } from '@/lib/cloud'
import { dollars } from '@/lib/credits'
import { cn } from '@/lib/utils'

export function BillingSettings() {
  const credits = useCredits()
  return <>
    <ErrorNote message={credits.error?.message} />
    {credits.data && <Rows>
      <Row icon={<I icon={Coins01Icon} size={20} className="text-hue-amber" />} title="OpenHut Credits" note={credits.data.left > 0 ? `${dollars(credits.data.left)} of ${dollars(credits.data.granted)} left` : `All ${dollars(credits.data.granted)} used. Agents on OpenHut models stop until more is added.`}>
        <span className={cn('text-base font-medium tabular-nums', credits.data.left > 0 ? 'text-ink' : 'text-mute')}>{credits.data.left > 0 ? dollars(credits.data.left) : 'Used up'}</span>
      </Row>
    </Rows>}
  </>
}
