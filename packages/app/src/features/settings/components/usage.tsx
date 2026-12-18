import { ArrowRight01Icon, Coins01Icon } from '@hugeicons/core-free-icons'
import { useQuery } from '@tanstack/react-query'
import { Usage, type AgentUsage, type CreditSummary } from '@openhut/common/usage.ts'
import { Face } from '@/components/agent-face'
import { CreditActions } from '@/components/credit-alert'
import { ErrorNote } from '@/components/error-note'
import { I, Row, Rows, Section, SettingsSkeleton } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { request } from '@/lib/api-client'
import { useEnableCredits } from '@/lib/cloud'
import { dollars, pace } from '@/lib/credits'
import { useAgents } from '@/lib/queries/agents'
import { useIsOwner } from '@/lib/queries/people'
import { useCloudUrl } from '@/lib/queries/setup'
import { USAGE_KEY } from '@/lib/query-keys'
import { cn } from '@/lib/utils'

const count = new Intl.NumberFormat('en-US')
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const names = new Intl.ListFormat('en-US', { type: 'conjunction', style: 'long' })

export function UsageReport() {
  const cloud = !!useCloudUrl()
  const usage = useQuery({ queryKey: USAGE_KEY, queryFn: () => request({ schema: Usage, path: '/api/usage' }) })
  if (usage.isPending) return <SettingsSkeleton count={3} />
  if (!usage.data) return <Rows>
    <Row wide icon={<I icon={Coins01Icon} size={20} className="text-hue-amber" />} title="Usage unavailable" note="Check your connection and try again.">
      <Button variant="secondary" disabled={usage.isFetching} onClick={() => void usage.refetch()}>Try again</Button>
    </Row>
  </Rows>
  const { agents, credits } = usage.data
  const historical = cloud && agents.some((agent) => Math.abs(agent.lifetime - agent.used) >= 0.000001)
  return <>
    {cloud && (credits ? <Balance credits={credits} /> : <NoCredits />)}
    <Section title="By agent, all time">
      <UsageTable agents={agents} cloud={cloud} out={credits?.left === 0} />
      <div className="grid gap-1.5 px-2.5 text-[13px]/[18px] text-mute">
        <p className="m-0">AI cost is estimated from list prices and isn’t charged by OpenHut. If you use a ChatGPT or Claude plan, you pay your plan’s price instead.</p>
        {historical && <p className="m-0">Compute includes time before the switch to compute credits.</p>}
        {!!credits && credits.other >= 0.01 && <p className="m-0">{dollars(credits.other)} of credit use comes from earlier charges or agents you can’t see.</p>}
      </div>
    </Section>
  </>
}

function Balance({ credits: { granted, used, left, over, weekUsd } }: { credits: CreditSummary }) {
  const out = left === 0
  const paused = useAgents().data?.filter((agent) => !agent.computer).map(({ name }) => name) ?? []
  const lasts = pace({ left, weekUsd })
  return <section aria-label="Compute credits" className="grid gap-2 px-2.5 text-sm text-body">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><span>Compute credits left</span><br /><strong className="text-[32px]/[38px] font-semibold text-ink tabular-nums">{dollars(left)}</strong></div>
      <CreditActions move={out} />
    </div>
    <div role="img" aria-label={`${dollars(used)} of ${dollars(granted)} used`} className="h-1.5 overflow-hidden rounded-full bg-mid">
      <div className={cn('h-full rounded-full', out ? 'bg-fail' : 'bg-primary')} style={{ width: `${out ? 100 : Math.min(100, left / granted * 100)}%` }} />
    </div>
    <p className="m-0 text-[13px]/[19px] text-mute">{dollars(used)} used of {dollars(granted)}.{out ? over >= 0.01 && ` The last run went ${dollars(over)} over.` : lasts && ` ${lasts}`}</p>
    {out
      ? paused.length > 0 && <p className="m-0 text-[13px]/[19px] text-mute"><strong className="font-medium text-ink">{names.format(paused)} {paused.length === 1 ? 'is' : 'are'} paused.</strong> Top up, or move them to your own computer. Agents there keep working.</p>
      : <p className="m-0 text-[13px]/[19px] text-mute">Updates when an agent finishes.</p>}
  </section>
}

function NoCredits() {
  const owner = useIsOwner()
  const enable = useEnableCredits()
  return <>
    {enable.isError && <ErrorNote message="We couldn’t set up credits. Try again later." />}
    <Rows>
      <Row wide icon={<I icon={Coins01Icon} size={20} className="text-hue-amber" />} title="Credits aren’t set up" note={owner ? 'Retry setup to use credits for your agents’ computers.' : 'Ask the team owner to retry setup.'}>
        {owner && <Button variant="secondary" disabled={enable.isPending} onClick={() => enable.mutate()}>{enable.isPending ? 'Setting up…' : 'Retry setup'}</Button>}
      </Row>
    </Rows>
  </>
}

function UsageTable({ agents, cloud, out }: { agents: AgentUsage[]; cloud: boolean; out: boolean }) {
  const known = new Map(useAgents().data?.map((agent) => [agent.id, agent]))
  if (!agents.length) return <p className="m-0 px-2.5 text-sm text-mute">No agents to show yet.</p>
  const columns = cn('grid items-center gap-2 px-2.5 text-right tabular-nums', cloud ? 'grid-cols-[minmax(0,1fr)_72px_80px_96px] phone:grid-cols-[minmax(0,1fr)_64px_72px]' : 'grid-cols-[minmax(0,1fr)_80px_96px]')
  const wide = cloud ? 'phone:hidden' : undefined
  const counted = agents.every((row) => row.tokens)
  const tokens = agents.reduce((sum, row) => sum + (row.tokens?.total ?? 0), 0)
  const priced = agents.filter((row) => row.aiCost !== null)
  return <div className="text-sm text-ink">
    <div className={cn(columns, 'border-b border-hair pb-2 text-[13px] text-mute')}>
      <span className="text-left">Agent</span>{cloud && <span>Compute</span>}<span>AI tokens</span><span className={wide}>Est. AI cost</span>
    </div>
    {agents.map(({ id, name, lifetime, runtimeSeconds, tokens: used, aiCost }) => {
      const agent = known.get(id)
      const cost = aiCost === null ? 'Unknown' : dollars(aiCost)
      const facts: [string, string][] = [...cloud ? [['Cloud runtime', runtimeSeconds === null ? 'Unavailable' : runtime(runtimeSeconds)] as [string, string]] : [],
        ...used ? [['Input', count.format(used.input)], ['Output', count.format(used.output)], ['Cache', count.format(used.cached)]] as [string, string][] : [], ['Est. AI cost', cost]]
      return <details key={id} className="group border-b border-hair">
        <summary className={cn(columns, 'cursor-pointer list-none rounded-lg py-2.5 hover:bg-hover [&::-webkit-details-marker]:hidden')}>
          <span className="flex min-w-0 items-center gap-2.5 text-left font-medium phone:gap-1.5">
            {agent && <Face agent={agent} size={28} still />}
            <span className="min-w-0 wrap-anywhere">{name}</span>
            {out && agent && !agent.computer && <span className="shrink-0 rounded-md bg-hover px-1.5 py-px text-xs font-normal text-body">Paused</span>}
            <I icon={ArrowRight01Icon} size={13} className="shrink-0 text-mute group-open:rotate-90" />
          </span>
          {cloud && <span>{dollars(lifetime)}</span>}
          <span title={used ? count.format(used.total) : undefined}>{used ? compact.format(used.total) : '—'}</span>
          <span className={cn(wide, aiCost === null && 'text-mute')}>{cost}</span>
        </summary>
        <dl className="m-0 flex flex-wrap gap-x-6 gap-y-2 px-2.5 pb-3 pl-12 text-[13px] text-mute tabular-nums phone:grid phone:grid-cols-2 phone:pl-2.5">
          {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="m-0 text-ink">{value}</dd></div>)}
        </dl>
      </details>
    })}
    <div className={cn(columns, 'items-start py-3 font-semibold')}>
      <span className="text-left">Total</span>{cloud && <span>{dollars(agents.reduce((sum, row) => sum + row.lifetime, 0))}</span>}
      <span title={counted ? count.format(tokens) : undefined}>{counted ? compact.format(tokens) : '—'}</span>
      <span className={wide}>{priced.length ? dollars(priced.reduce((sum, row) => sum + (row.aiCost ?? 0), 0)) : 'Unknown'}
        {priced.length > 0 && priced.length < agents.length && <small className="block text-xs font-normal text-mute">{priced.length} of {agents.length} agents</small>}</span>
    </div>
  </div>
}

function runtime(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor(seconds / 60) % 60
  const s = seconds % 60
  return [h && `${h}h`, m && `${m}m`, !h && s && `${s}s`].filter(Boolean).join(' ') || '0s'
}
