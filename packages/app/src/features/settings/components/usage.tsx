import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { byName } from '@/config/catalog'
import { botPath } from '@/config/paths'
import { Face } from '@/components/bot-face'
import { LoadError } from '@/components/error-note'
import { ListNote, Rows, SettingsSkeleton } from '@/components/rows'
import { I } from '@/components/ui/icon'
import { useBots } from '@/db/bots'
import { withBase } from '@/lib/base'
import { compact, runtime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useUsage } from '@/db/usage'

const count = new Intl.NumberFormat('en-US')
const COLUMNS = 'grid grid-cols-[minmax(0,1fr)_minmax(0,26%)_minmax(0,24%)] items-center gap-3 px-2.5 text-right tabular-nums phone:gap-1.5 phone:px-4'

export function UsageReport() {
  const usage = useUsage()
  const roster = useBots()
  if (usage.isPending || roster.isPending) return <SettingsSkeleton count={3} />
  if (!usage.data) return <LoadError of={usage} line="Couldn’t load usage." />
  const { agents } = usage.data
  if (!agents.length) return <ListNote>No bots to show yet.</ListNote>
  const known = new Map(roster.data?.map((bot) => [bot.id, bot]))
  const rows = byName(agents, (row) => row.name).sort((a, b) => (b.tokens?.total ?? 0) - (a.tokens?.total ?? 0) || (b.runtimeSeconds ?? 0) - (a.runtimeSeconds ?? 0))
  const tokens = agents.every((row) => row.tokens) ? agents.reduce((sum, row) => sum + (row.tokens?.total ?? 0), 0) : null
  const seconds = agents.every((row) => row.runtimeSeconds !== null) ? agents.reduce((sum, row) => sum + (row.runtimeSeconds ?? 0), 0) : null
  return <div className="text-sm text-ink">
    <div className={cn(COLUMNS, 'pb-2 text-caption text-mute phone:pt-2')}>
      <span className="text-left">Bot</span><span>AI<span className="hidden phone:inline"> tokens</span></span><span>Compute</span>
    </div>
    <Rows>
      {rows.map(({ id, name, tokens, runtimeSeconds }) => (
        <a key={id} href={withBase(botPath({ botId: id, dialog: 'setup', detail: 'usage' }))}
          className={cn(COLUMNS, 'min-h-12 rounded-lg py-2.5 text-ink no-underline hover:bg-hover focus-visible:bg-hover phone:min-h-14')}>
          <span className="flex min-w-0 items-center gap-2.5 text-left font-medium phone:gap-1.5">
            <Face bot={known.get(id) ?? { id, instructions: '' }} size={28} still />
            <span title={name} className="min-w-0 wrap-anywhere">{name}</span>
            <I icon={ArrowRight01Icon} size={13} className="shrink-0 text-mute" />
          </span>
          <Amounts tokens={tokens?.total ?? null} seconds={runtimeSeconds} />
        </a>
      ))}
      <div className={cn(COLUMNS, 'py-3 font-medium')}>
        <span className="text-left">Total</span><Amounts tokens={tokens} seconds={seconds} />
      </div>
    </Rows>
  </div>
}

function Amounts({ tokens, seconds }: { tokens: number | null; seconds: number | null }) {
  return <>
    <span title={tokens === null ? 'Tokens unavailable' : count.format(tokens) + ' tokens'}>{tokens === null ? '—' : <>{compact.format(tokens)} <span className="text-caption font-normal text-mute phone:sr-only">tokens</span></>}</span>
    <span className="wrap-anywhere" title={seconds === null ? 'Compute time unavailable' : undefined}>{seconds === null ? '—' : runtime(seconds)}</span>
  </>
}
