import type { Bot } from '@openhut/common/bots/bot.ts'
import { splitModelKey } from '@openhut/common/models/provider.ts'
import { LoadError } from '@/components/error-note'
import { Section, SettingsSkeleton } from '@/components/rows'
import { useHomeComputer } from '@/db/computers'
import { useUsage } from '@/db/usage'
import { dollars, runtime } from '@/lib/format'

const count = new Intl.NumberFormat('en-US')

export function BotUsagePanel({ bot }: { bot: Bot }) {
  const usage = useUsage()
  const home = useHomeComputer()
  if (usage.isPending) return <SettingsSkeleton count={3} />
  if (!usage.data) return <LoadError of={usage} line="Couldn’t load usage." />
  const row = usage.data.agents.find(({ id }) => id === bot.id)
  if (!row) return <p className="text-sm text-mute">No usage to show yet.</p>
  const { tokens, aiCost, runtimeSeconds, used, lifetime } = row
  return <div className="grid gap-7">
    <Section title="AI">
      <dl className="m-0">
        <Fact label="Current model" value={bot.modelName ?? splitModelKey(bot.model ?? '')?.model ?? 'Unavailable'} />
        <Fact label="Total tokens" value={tokens ? count.format(tokens.total) : 'Unavailable'} />
        {tokens && <>
          <Fact label="New input" value={count.format(tokens.input)} />
          <Fact label="Output" value={count.format(tokens.output)} />
          <Fact label="Read again from cache" value={count.format(tokens.cached)} />
          <Fact label="Same use at API prices" value={aiCost === null ? 'No list price yet' : dollars(aiCost)} />
        </>}
      </dl>
      {tokens && <p className="m-0 text-caption text-mute">OpenHut never bills for AI. Your provider’s rates or plan apply.</p>}
    </Section>
    <Section title="Compute">
      <dl className="m-0">
        <Fact label="Runs on" value={bot.computer?.name ?? home} />
        <Fact label="Compute time" value={runtimeSeconds === null ? 'Unavailable' : runtime(runtimeSeconds)} />
        {usage.data.credits && <>
          <Fact label="Cloud credits used" value={dollars(used)} />
          {Math.abs(lifetime - used) >= 0.000001 && <Fact label="All-time Cloud cost" value={dollars(lifetime)} />}
        </>}
      </dl>
    </Section>
  </div>
}

function Fact({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between gap-4 border-b border-hair py-2.5 text-sm last:border-0">
    <dt className="text-mute">{label}</dt><dd className="m-0 text-right wrap-anywhere text-ink tabular-nums">{value}</dd>
  </div>
}
