import type { Bot } from '@openhut/common/bots/bot.ts'
import { Coins01Icon } from '@hugeicons/core-free-icons'
import type { CreditSummary } from '@openhut/common/usage.ts'
import { CreditActions } from '@/components/credit-alert'
import { ErrorNote, LoadError } from '@/components/error-note'
import { Row, Rows, Section, SettingsSkeleton } from '@/components/rows'
import { UsageBar } from '@/components/usage-bar'
import { I } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { withBase } from '@/lib/base'
import { useEnableCredits } from '@/lib/cloud'
import { dollars } from '@/lib/format'
import { pace } from '../credits'
import { useBots } from '@/db/bots'
import { useIsAdmin, useIsOwner } from '@/db/people'
import { useUsage } from '@/db/usage'
import { cn } from '@/lib/utils'

const names = new Intl.ListFormat('en-US', { type: 'conjunction', style: 'long' })
const LINK = 'text-ink underline underline-offset-2'
const NOTE = 'm-0 text-caption/5 text-pretty text-mute phone:text-[14px]/5'
const LOW = 0.1

export function BillingSettings({ phone = false }: { phone?: boolean }) {
  const usage = useUsage()
  const roster = useBots()
  if (usage.isPending || roster.isPending) return <SettingsSkeleton />
  if (!usage.data) return <LoadError of={usage} line="Couldn’t load billing." />
  const { credits } = usage.data
  return credits ? <Balance credits={credits} phone={phone} bots={roster.data ?? []} /> : <NoCredits />
}

function Balance({ credits: { granted, used, left, over, weekUsd, other }, bots, phone }: { credits: CreditSummary; bots: Bot[]; phone: boolean }) {
  const admin = useIsAdmin()
  const out = left === 0
  const low = !out && left < granted * LOW
  const cloud = bots.filter((bot) => !bot.computer).map(({ name }) => name)
  const own = bots.length - cloud.length
  const lasts = pace({ left, weekUsd })
  const pauses = cloud.length === bots.length
    ? cloud.length === 1 ? 'Your bot runs on Cloud, so it pauses at $0.' : `All ${cloud.length} bots run on Cloud, so they pause at $0.`
    : cloud.length === 1 ? `${cloud[0]} runs on Cloud, so it pauses at $0.` : `${cloud.length} bots run on Cloud, so they pause at $0.`
  return <Section title="Cloud compute credits">
    <div className="grid gap-2.5 px-2.5 text-sm text-body phone:rounded-2xl phone:bg-card phone:p-3.5 dark:phone:bg-raised/75">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-baseline gap-2">
          <strong className="text-[32px]/[38px] font-semibold text-ink tabular-nums phone:text-[28px]/[34px]">{dollars(left)}</strong>
          <span className="text-mute">left{granted > 0 && ` of ${dollars(granted)}`}</span>
        </div>
        {!phone && <CreditActions move={out} />}
      </div>
      <div role="img" aria-label={`${dollars(used)} of ${dollars(granted)} used`}><UsageBar percent={out ? 100 : used / granted * 100} tone={out || low ? 'warn' : 'cloud'} /></div>
      {out && cloud.length > 0 && <p className={NOTE}>
        <strong className="font-medium text-ink">{cloud.length > 3 ? `${cloud.length} bots are` : `${names.format(cloud)} ${cloud.length === 1 ? 'is' : 'are'}`} paused.</strong> Move them to your own computer to resume.{own > 0 && ' Bots there keep working.'}
      </p>}
      {other >= 0.01 && <p className={NOTE}>{dollars(other)} went to earlier charges or bots you can’t see.</p>}
      {out && over >= 0.01 && <p className={NOTE}>The last run went {dollars(over)} over.</p>}
      {!out && (low || lasts) && <p className={NOTE}>
        {low && <strong className="font-medium text-ink">Almost out. </strong>}{low && cloud.length > 0 && `${pauses} `}{lasts}
      </p>}
      {phone && <CreditActions move={out} />}
    </div>
    <p className={cn(NOTE, 'px-2.5 phone:px-3.5')}>Credits cover computer time on OpenHut Cloud. Your own computer uses none.{admin && !out && <> <a href={withBase('/settings/computers')} className={LINK}>Connect a computer</a></>}</p>
  </Section>
}

function NoCredits() {
  const owner = useIsOwner()
  const enable = useEnableCredits()
  return <>
    {enable.isError && <ErrorNote message="We couldn’t set up credits. Try again later." />}
    <Rows>
      <Row wide icon={<I icon={Coins01Icon} size={20} className="text-hue-amber" />} title="Credits aren’t set up" note={owner ? 'Retry setup to use credits for your bots’ computers.' : 'Ask the team owner to retry setup.'}>
        {owner && <Button variant="secondary" disabled={enable.isPending} onClick={() => enable.mutate()}>{enable.isPending ? 'Setting up…' : 'Retry setup'}</Button>}
      </Row>
    </Rows>
  </>
}
