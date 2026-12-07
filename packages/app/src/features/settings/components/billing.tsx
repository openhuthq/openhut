import { Coins01Icon } from '@hugeicons/core-free-icons'
import { ErrorNote } from '@/components/error-note'
import { I, Row, Rows } from '@/components/kit'
import { useCredits } from '@/lib/cloud'
import { dollars } from '@/lib/credits'

export function BillingSettings() {
  const credits = useCredits()
  return <>
    <ErrorNote message={credits.error?.message} />
    {credits.data && <Rows>
      <Row icon={<I icon={Coins01Icon} size={20} className="text-hue-amber" />} title="OpenHut Credits" note={`${dollars(credits.data.granted - credits.data.left)} used of ${dollars(credits.data.granted)}`}>
        <span className="text-[15px] font-medium text-ink tabular-nums">{dollars(credits.data.left)} left</span>
      </Row>
    </Rows>}
  </>
}
