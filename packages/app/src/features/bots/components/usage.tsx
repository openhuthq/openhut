import type { ReactNode } from 'react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { splitModelKey } from '@openhut/common/models/provider.ts'
import { LoadError } from '@/components/error-note'
import { EmptyState } from '@/components/empty-state'
import { Bone, ListNote, Rows, Section } from '@/components/rows'
import { useHomeComputer } from '@/db/computers'
import { useUsage } from '@/db/usage'
import { dollars, runtime } from '@/lib/format'

const count = new Intl.NumberFormat('en-US')

export function BotUsagePanel({ bot }: { bot: Bot }) {
  const usage = useUsage()
  const home = useHomeComputer()
  if (usage.error && !usage.data) return <LoadError of={usage} line="Couldn’t load usage." />
  const row = usage.data?.agents.find(({ id }) => id === bot.id)
  if (usage.data && !row) return <EmptyState art="usage" title="No usage yet" line={`What ${bot.name} uses shows up here once it starts working.`} />
  const tokens = row?.tokens ?? undefined
  const amount = (value: string | undefined) => value ?? <Bone>Loading</Bone>
  return <>
    <Section title="AI">
      <Rows>
        <Fact label="Current model" value={bot.modelName ?? splitModelKey(bot.model ?? '')?.model ?? 'Unavailable'} />
        <Fact label="Total tokens" value={amount(row && (tokens ? count.format(tokens.total) : 'Unavailable'))} />
        {(!row || tokens) && <>
          <Fact label="New input" value={amount(tokens && count.format(tokens.input))} />
          <Fact label="Output" value={amount(tokens && count.format(tokens.output))} />
          <Fact label="Read again from cache" value={amount(tokens && count.format(tokens.cached))} />
          <Fact label="Same use at API prices" value={amount(row && (row.aiCost === null ? 'No list price yet' : dollars(row.aiCost)))} />
        </>}
      </Rows>
      {tokens && <ListNote>OpenHut never bills for AI. Your provider’s rates or plan apply.</ListNote>}
    </Section>
    <Section title="Compute">
      <Rows>
        <Fact label="Runs on" value={bot.computer?.name ?? home} />
        <Fact label="Compute time" value={amount(row && (row.runtimeSeconds === null ? 'Unavailable' : runtime(row.runtimeSeconds)))} />
        {row && usage.data?.credits && <Fact label="Cloud credits used" value={dollars(row.used)} />}
        {row && usage.data?.credits && Math.abs(row.lifetime - row.used) >= 0.000001 && <Fact label="All-time Cloud cost" value={dollars(row.lifetime)} />}
      </Rows>
    </Section>
  </>
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return <div className="flex min-h-12 items-center justify-between gap-4 px-2.5 py-2 text-sm phone:px-4 phone:not-first:before:left-4!">
    <span className="font-medium text-ink">{label}</span><span className="text-right wrap-anywhere text-body tabular-nums">{value}</span>
  </div>
}
