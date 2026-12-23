import { useState, type ReactNode } from 'react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { ArrowRight01Icon, Coins01Icon } from '@hugeicons/core-free-icons'
import { useQuery } from '@tanstack/react-query'
import { providerInfo, splitModelKey, type ProviderId } from '@openhut/common/models/provider.ts'
import { Usage, type BotUsage, type CreditSummary } from '@openhut/common/usage.ts'
import { Face, FaceStack } from '@/components/bot-face'
import { CreditActions } from '@/components/credit-alert'
import { ErrorNote, LoadError } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { Row, Rows, Section, SettingsSkeleton } from '@/components/rows'
import { UsageBar } from '@/components/usage-bar'
import { I } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { request } from '@/lib/api-client'
import { withBase } from '@/lib/base'
import { useEnableCredits } from '@/lib/cloud'
import { dollars, pace } from '@/features/settings/credits'
import { useBots } from '@/db/bots'
import { useHomeComputer } from '@/db/computers'
import { useIsAdmin, useIsOwner } from '@/db/people'
import { useCloudUrl } from '@/db/setup'
import { compact } from '@/lib/format'
import { PLAN_LIMITS } from '@/lib/plan-limits'
import { USAGE_KEY } from '@/lib/query-keys'
import { cn } from '@/lib/utils'

const count = new Intl.NumberFormat('en-US')
const names = new Intl.ListFormat('en-US', { type: 'conjunction', style: 'long' })
const LINK = 'text-ink underline underline-offset-2'
const NOTE = 'm-0 text-caption/5 text-pretty text-mute phone:text-[14px]/5'
const LOW = 0.1

type Shown = 'ai' | 'cloud'
type Payer = { id: ProviderId; plan: boolean; bots: Bot[] }

export function UsageReport({ phone = false, claudeLimits }: { phone?: boolean; claudeLimits?: ReactNode }) {
  const cloud = !!useCloudUrl()
  const [shown, setShown] = useState<Shown>('ai')
  const usage = useQuery({ queryKey: USAGE_KEY, queryFn: () => request({ schema: Usage, path: '/api/usage' }) })
  const roster = useBots()
  const bots = roster.data ?? []
  const payers = payersOf(bots)
  const ai = payers.length > 0 && <AiSection payers={payers} claudeLimits={claudeLimits} />
  if (roster.isPending) return <Section title="AI"><SettingsSkeleton /></Section>
  if (usage.isPending) return <>
    {ai}
    <Section title={cloud ? 'Cloud computers' : 'By bot'}><SettingsSkeleton count={cloud ? 1 : Math.max(1, bots.length)} /></Section>
  </>
  if (!usage.data) return <LoadError of={usage} line="Couldn’t load usage." />
  const { agents, credits } = usage.data
  return <>
    {ai}
    {cloud && (credits ? <Balance credits={credits} phone={phone} bots={bots} /> : <NoCredits />)}
    <Section title="By bot" action={credits && <ToggleGroup variant="segmented" aria-label="Show by bot" value={shown} onPick={(next) => setShown(next as Shown)}>
      <ToggleGroupItem value="ai">AI tokens</ToggleGroupItem><ToggleGroupItem value="cloud">Cloud credits</ToggleGroupItem>
    </ToggleGroup>}>
      {!agents.length ? <p className="m-0 px-2.5 text-sm text-mute">No bots to show yet.</p>
        : credits && shown === 'cloud' ? <CreditTable agents={agents} credits={credits} bots={bots} phone={phone} />
          : <TokenTable agents={agents} bots={bots} phone={phone} planned={payers.every(({ plan }) => plan)} />}
    </Section>
  </>
}

function payersOf(bots: Bot[]): Payer[] {
  const payers = new Map<ProviderId, Payer>()
  for (const bot of bots) {
    const id = splitModelKey(bot.model ?? '')?.provider
    if (!id) continue
    const payer = payers.get(id) ?? { id, plan: providerInfo(id).kind === 'subscription', bots: [] }
    payers.set(id, { ...payer, bots: [...payer.bots, bot] })
  }
  return [...payers.values()].sort((a, b) => Number(b.plan) - Number(a.plan) || Number(b.id === 'claude') - Number(a.id === 'claude'))
}

function AiSection({ payers, claudeLimits }: { payers: Payer[]; claudeLimits: ReactNode }) {
  const plans = payers.some(({ plan }) => plan)
  const keys = payers.some(({ plan }) => !plan)
  const paid = plans && keys ? 'Paid through your plans and keys' : plans ? 'Paid through your AI plans' : 'Paid through your API keys'
  return <Section title="AI" action={<span className="text-mute">{paid}</span>}>
    {payers.some(({ id }) => id === 'claude' || id === 'codex') && <p className={cn(NOTE, 'px-2.5 phone:order-last phone:px-3.5')}>{PLAN_LIMITS}</p>}
    <Rows>{payers.map(({ id, plan, bots }) => <div key={id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,340px)] items-start gap-x-6 gap-y-3 px-2.5 py-3 text-sm text-ink max-[840px]:grid-cols-1 phone:px-3.5 phone:py-3.5 phone:text-[15px]">
      <div className="flex items-start gap-3">
        <span className="flex w-6 shrink-0 justify-center"><Glyph name={id} size={20} /></span>
        <div className="grid min-w-0 gap-1.5">
          <span className="font-medium">{providerInfo(id).short}</span>
          <span className="flex items-center gap-2 text-caption text-mute phone:text-[14px]">
            <FaceStack size={22} max={8} label={names.format(bots.map(({ name }) => name))} faces={bots.map((bot) => ({ key: bot.id, name: bot.name, face: <Face bot={bot} size={22} still /> }))} />
            {bots.length === 1 ? '1 bot' : `${bots.length} bots`}
          </span>
        </div>
      </div>
      <div className={NOTE}>{id === 'claude' ? claudeLimits : plan ? <>
        OpenHut can’t read this plan’s limit yet.
        {id === 'codex' && <><br /><a href="https://chatgpt.com" target="_blank" rel="noreferrer" className={LINK}>Check it on ChatGPT</a></>}
      </> : 'Billed to your team’s API key.'}</div>
    </div>)}</Rows>
  </Section>
}

function Balance({ credits: { granted, used, left, over, weekUsd }, bots, phone }: { credits: CreditSummary; bots: Bot[]; phone: boolean }) {
  const admin = useIsAdmin()
  const out = left === 0
  const low = !out && left < granted * LOW
  const cloud = bots.filter((bot) => !bot.computer).map(({ name }) => name)
  const own = bots.length - cloud.length
  const lasts = pace({ left, weekUsd })
  const pauses = cloud.length === bots.length
    ? cloud.length === 1 ? 'Your bot runs on Cloud, so it pauses at $0.' : `All ${cloud.length} bots run on Cloud, so they pause at $0.`
    : cloud.length === 1 ? `${cloud[0]} runs on Cloud, so it pauses at $0.` : `${cloud.length} bots run on Cloud, so they pause at $0.`
  return <Section title="Cloud computers" action={<span className="text-mute">Paid with OpenHut credits</span>}>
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
        <strong className="font-medium text-ink">{cloud.length > 3 ? `${cloud.length} bots are` : `${names.format(cloud)} ${cloud.length === 1 ? 'is' : 'are'}`} paused.</strong> Top up, or move them to your own computer.{own > 0 && ' Bots there keep working.'}
      </p>}
      {out && over >= 0.01 && <p className={NOTE}>The last run went {dollars(over)} over.</p>}
      {!out && (low || lasts) && <p className={NOTE}>
        {low && <strong className="font-medium text-ink">Almost out. </strong>}{low && cloud.length > 0 && `${pauses} `}{lasts}
      </p>}
      {phone && <CreditActions move={out} />}
    </div>
    <p className={cn(NOTE, 'px-2.5 phone:px-3.5')}>Credits pay for computer time on OpenHut Cloud, not for AI. Your own computer uses none.{admin && !out && <> <a href={withBase('/settings/computers')} className={LINK}>Connect a computer</a></>}</p>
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

type TableProps = { agents: BotUsage[]; bots: Bot[]; phone: boolean }

function TokenTable({ agents, bots, phone, planned }: TableProps & { planned: boolean }) {
  const known = new Map(bots.map((bot) => [bot.id, bot]))
  const rows = [...agents].sort((a, b) => (b.tokens?.total ?? 0) - (a.tokens?.total ?? 0))
  const counted = agents.every((row) => row.tokens)
  const total = agents.reduce((sum, row) => sum + (row.tokens?.total ?? 0), 0)
  const cached = agents.reduce((sum, row) => sum + (row.tokens?.cached ?? 0), 0)
  const most = rows[0]?.tokens?.total ?? 0
  return <>
    <Table phone={phone} heads={['Bot', 'Current model', 'Tokens, all time']} total={counted ? compact.format(total) : '—'} totalTitle={counted ? count.format(total) : undefined}>
      {rows.map(({ id, name, tokens, aiCost }) => {
        const bot = known.get(id)
        const model = splitModelKey(bot?.model ?? '')
        const price = aiCost === null ? 'No list price yet' : `${dollars(aiCost)}${planned ? ', not billed' : ''}`
        return <BotRow key={id} phone={phone} bot={bot} id={id} name={name} tone="ai" percent={most ? (tokens?.total ?? 0) / most * 100 : 0}
          amount={tokens ? compact.format(tokens.total) : '—'} title={tokens ? count.format(tokens.total) : undefined}
          detail={model && <><Glyph name={model.provider} size={15} /><span className="truncate">{bot?.modelName ?? model.model}</span></>}
          facts={tokens ? [['New input', compact.format(tokens.input)], ['Output', compact.format(tokens.output)], ['Read again from cache', compact.format(tokens.cached)], ['Same use at API prices', price]] : [['AI tokens', 'Unavailable']]} />
      })}
    </Table>
    <p className={cn(NOTE, 'px-2.5 phone:px-3.5')}>OpenHut never bills for AI.{cached > total / 2 && ' Most tokens are earlier text a bot reads again from cache.'}</p>
  </>
}

export function CreditTable({ agents, credits, bots, phone }: TableProps & { credits: CreditSummary }) {
  const home = useHomeComputer()
  const known = new Map(bots.map((bot) => [bot.id, bot]))
  const rows = [...agents].sort((a, b) => b.used - a.used)
  const most = rows[0]?.used ?? 0
  return <>
    <Table phone={phone} heads={['Bot', 'Runs on', 'Credits used']} total={dollars(credits.used)} extra={credits.other >= 0.01 && <>
      <span>Earlier charges and bots you can’t see</span><span className="shrink-0">{dollars(credits.other)}</span>
    </>}>
      {rows.map(({ id, name, used, lifetime, runtimeSeconds }) => {
        const bot = known.get(id)
        return <BotRow key={id} phone={phone} bot={bot} id={id} name={name} tone="cloud" percent={most ? used / most * 100 : 0} amount={dollars(used)}
          paused={credits.left === 0 && !!bot && !bot.computer} detail={bot && <span className="truncate">{bot.computer?.name ?? home}</span>}
          facts={[['Time on Cloud, all time', runtimeSeconds === null ? 'Unavailable' : runtime(runtimeSeconds)], ['Cost of that time', dollars(lifetime)]]} />
      })}
    </Table>
    <p className={cn(NOTE, 'px-2.5 phone:px-3.5')}>Updates when a bot finishes.</p>
  </>
}

const COLUMNS = 'grid grid-cols-[minmax(0,1fr)_140px_200px] items-center gap-4 px-2.5 max-[840px]:grid-cols-[minmax(0,1fr)_110px_100px]'

function Table({ phone, heads, total, totalTitle, extra, children }: { phone: boolean; heads: [string, string, string]; total: string; totalTitle?: string; extra?: ReactNode; children: ReactNode }) {
  const last = <>
    {extra && <div className="flex justify-between gap-4 border-b border-hair px-2.5 py-3 text-mute tabular-nums phone:border-0 phone:px-3.5">{extra}</div>}
    <div className="flex justify-between gap-4 px-2.5 py-3 font-semibold text-ink tabular-nums phone:px-3.5"><span>Total</span><span title={totalTitle}>{total}</span></div>
  </>
  if (phone) return <div className="text-[15px]"><Rows>{children}{last}</Rows></div>
  return <div className="text-sm text-ink">
    <div className={cn(COLUMNS, 'border-b border-hair pb-2 text-caption text-mute')}><span>{heads[0]}</span><span>{heads[1]}</span><span className="text-right">{heads[2]}</span></div>
    {children}{last}
  </div>
}

type BotRowProps = { id: string; name: string; bot?: Bot; phone: boolean; tone: Shown; percent: number; amount: string; title?: string; paused?: boolean; detail?: ReactNode; facts: [string, string][] }

function BotRow({ id, name, bot, phone, tone, percent, amount, title, paused, detail, facts }: BotRowProps) {
  const face = <Face bot={bot ?? { id, instructions: '' }} size={phone ? 34 : 28} still />
  const tag = paused && <span className="shrink-0 rounded-md bg-warning-subtle px-1.5 py-px text-xs font-normal text-warning-foreground">Paused</span>
  const arrow = <I icon={ArrowRight01Icon} size={13} className="shrink-0 text-mute transition-transform group-open:rotate-90 motion-reduce:transition-none" />
  if (phone) return <details className="group text-ink tabular-nums">
    <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-3.5 py-2.5 active:bg-hover focus-visible:bg-hover [&::-webkit-details-marker]:hidden">
      {face}
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="truncate text-[16px]/5 font-medium" title={name}>{name}</span>
        <span className="flex min-w-0 items-center gap-1.5 text-[14px]/5 text-mute">{detail}{tag}</span>
      </span>
      <span className="grid w-19 shrink-0 gap-1.5 text-right font-medium"><span>{amount}</span><UsageBar percent={percent} tone={tone} className="h-1" /></span>
      {arrow}
    </summary>
    <Facts facts={facts} />
  </details>
  return <details className="group border-b border-hair">
    <summary className={cn(COLUMNS, 'cursor-pointer list-none rounded-lg py-2.5 hover:bg-hover focus-visible:bg-hover [&::-webkit-details-marker]:hidden')}>
      <span className="flex min-w-0 items-center gap-2.5 font-medium">{face}<span className="min-w-0 wrap-anywhere">{name}</span>{tag}{arrow}</span>
      <span className="flex min-w-0 items-center gap-1.5 text-caption text-mute">{detail}</span>
      <span className="grid grid-cols-[minmax(0,1fr)_58px] items-center gap-3 text-right tabular-nums max-[840px]:grid-cols-1"><UsageBar percent={percent} tone={tone} className="max-[840px]:hidden" /><span title={title}>{amount}</span></span>
    </summary>
    <Facts facts={facts} />
  </details>
}

function Facts({ facts }: { facts: [string, string][] }) {
  return <dl className="m-0 flex flex-wrap gap-x-7 gap-y-2.5 px-2.5 pb-3.5 pl-12 text-caption text-mute tabular-nums phone:pl-[60px] phone:text-[14px]/5">
    {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="m-0 text-ink">{value}</dd></div>)}
  </dl>
}

function runtime(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor(seconds / 60) % 60
  const s = seconds % 60
  return [h && `${h}h`, m && `${m}m`, !h && s && `${s}s`].filter(Boolean).join(' ') || '0s'
}
