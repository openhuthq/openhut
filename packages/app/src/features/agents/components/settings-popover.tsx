import { useState, type ComponentProps, type ReactNode } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import { AiBrain01Icon, AiMagicIcon, ArrowLeft01Icon, ArrowRight01Icon, ArrowUpRight01Icon, BookOpen01Icon, Globe02Icon, HistoryIcon, Link01Icon, Notification01Icon, PlusSignIcon, SlidersHorizontalIcon, SourceCodeIcon, Tick02Icon, UserGroupIcon, WebhookIcon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { modelKey } from '@openhut/common/models/provider.ts'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { Tooltip } from '@/components/ui/tooltip'
import { Face } from '@/components/agent-face'
import { Glyph } from '@/components/glyph'
import { I, ICON_BUTTON } from '@/components/kit'
import { ModelValue } from '@/components/model-picker'
import { agentPath, type AgentDialog } from '@/config/paths'
import { useChannels } from '@/features/agents/api/channels'
import { useSkills } from '@/features/agents/api/skills'
import { ORDER } from '@/features/agents/channels/channel-kinds'
import { useAgentProviders } from '@/features/agents/components/model-rows'
import { glyphOf } from '@/lib/models'
import { useUpdateAgent } from '@/lib/queries/agents'
import { useFeatures } from '@/lib/queries/computers'
import { useRoutines } from '@/lib/queries/routines'
import { useWebhooks } from '@/lib/queries/webhooks'
import { navigate } from '@/lib/router'
import { toastError } from '@/lib/toast'
import { cn } from '@/lib/utils'

type Level = 'main' | 'model' | 'channels'

const ROW = 'flex h-9 w-full shrink-0 items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 text-left text-[13.5px] font-normal text-ink no-underline hover:bg-hover disabled:opacity-50 disabled:hover:bg-transparent'
const VALUE = 'ml-auto flex min-w-0 items-center gap-1.5 pl-3 text-[13px] text-mute'
const CHANNEL_NAMES = { slack: 'Slack', discord: 'Discord', telegram: 'Telegram' } as const

export function SettingsPopover({ agent, overview }: { agent: Agent; overview?: ReactNode }) {
  const [shown, setShown] = useState(false)
  return <Popover open={shown} onOpenChange={setShown}>
    <Tooltip label="Settings"><PopoverTrigger render={<SettingsButton agent={agent} on={shown} />} /></Tooltip>
    <PopoverContent align="end" sideOffset={8} aria-label={`Settings for ${agent.name}`} className="w-[320px] max-w-[320px] gap-0 rounded-xl p-1.5">
      {shown && <SettingsMenu agent={agent} overview={overview} onDone={() => setShown(false)} />}
    </PopoverContent>
  </Popover>
}

export function SettingsButton({ agent, on, ...props }: { agent: Agent; on: boolean } & ComponentProps<'button'>) {
  return <Button type="button" variant="bare" aria-label={`Settings for ${agent.name}`} aria-expanded={on} className={cn(ICON_BUTTON, 'size-9 rounded-full text-mute hover:text-ink', on && 'bg-picked text-ink')} {...props}><I icon={SlidersHorizontalIcon} size={17} /></Button>
}

export function SettingsMenu({ agent, overview, onDone }: { agent: Agent; overview?: ReactNode; onDone?: () => void }) {
  const [level, setLevel] = useState<Level>('main')
  const go = (dialog: AgentDialog, detail?: string) => { onDone?.(); navigate(agentPath({ agentId: agent.id, dialog, ...detail && { detail } })) }
  if (level === 'model') return <Models agent={agent} onBack={() => setLevel('main')} onSetUp={() => { onDone?.(); navigate('/settings/models') }} />
  if (level === 'channels') return <Channels agent={agent} onBack={() => setLevel('main')} go={go} />
  return <>
    {overview && <div onClick={(event) => { if (onDone && (event.target as Element).closest('a,button')) onDone() }}>{overview}</div>}
    <Main agent={agent} go={go} onLevel={setLevel} />
  </>
}

function Main({ agent, go, onLevel }: { agent: Agent; go: (dialog: AgentDialog, detail?: string) => void; onLevel: (level: Level) => void }) {
  const providers = useAgentProviders(agent)
  const skills = useSkills(agent.id).data
  const channels = useChannels(agent.id).data
  const routines = useRoutines(agent.id).data
  const webhooks = useWebhooks(agent.id).data
  const update = useUpdateAgent(agent.id)
  const features = useFeatures(agent.runsOn ?? undefined)
  const change = (patch: Parameters<typeof update.mutate>[0]) => update.mutate(patch, { onError: toastError })
  const browser = features.browser || agent.browser
  return <>
    <Button type="button" variant="bare" disabled={!agent.canEdit} onClick={() => go('does')} className="flex h-auto w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left font-normal hover:bg-hover disabled:hover:bg-transparent">
      <Face agent={agent} size={32} />
      <span className="flex min-w-0 flex-1 flex-col"><span className="truncate text-[14px]/[20px] font-medium text-ink">{agent.name}</span><span className="truncate text-[12.5px]/[18px] text-mute">{agent.summary || 'Add what it does'}</span></span>
    </Button>
    <Group>
      <Row icon={AiMagicIcon} label="Model" disabled={!agent.canEdit} onClick={() => onLevel('model')} value={<ModelValue providers={providers} value={agent.model} known={agent.modelName} />} more />
      <Row icon={AiBrain01Icon} label="Memory" onClick={() => go('setup', 'memory')} more />
      <Row icon={BookOpen01Icon} label="Skills" onClick={() => go('setup', 'skills')} value={count(skills)} more />
    </Group>
    <Group title="Reach">
      <Row icon={Link01Icon} label="Apps" onClick={() => go('setup', 'connections')} more />
      <Row icon={Notification01Icon} label="Channels" onClick={() => onLevel('channels')} value={channels?.length ? channels.map((channel) => CHANNEL_NAMES[channel.kind]).join(', ') : undefined} more />
      <Row icon={HistoryIcon} label="Routines" onClick={() => go('routines')} value={count(routines)} more />
      <Row icon={WebhookIcon} label="Webhooks" onClick={() => go('webhooks')} value={count(webhooks)} more />
    </Group>
    <Group title="Computer">
      <Toggle icon={Globe02Icon} label="Browser" checked={agent.browser} disabled={!browser || !agent.canEdit || update.isPending} note={browser ? undefined : 'Not available'} onChange={() => change({ browser: !agent.browser })} />
      {agent.canManage && <Toggle icon={SourceCodeIcon} label="Run code" checked={agent.codeExecution} disabled={update.isPending} onChange={() => change({ codeExecution: !agent.codeExecution })} />}
      {agent.canManage && <Toggle icon={UserGroupIcon} label="Whole team can use it" checked={agent.shared} disabled={update.isPending} onChange={() => change({ shared: !agent.shared })} />}
    </Group>
    <div className="mt-1.5 border-t-[0.5px] border-hair pt-1.5">
      <Button type="button" variant="bare" className={ROW} onClick={() => go('setup', 'general')}>All settings<I icon={ArrowUpRight01Icon} size={14} className="ml-auto text-mute" /></Button>
    </div>
  </>
}

function Models({ agent, onBack, onSetUp }: { agent: Agent; onBack: () => void; onSetUp: () => void }) {
  const providers = useAgentProviders(agent)
  const update = useUpdateAgent(agent.id)
  const picked = (update.isPending ? update.variables.model : undefined) ?? agent.model
  const offered = (providers ?? []).filter((provider) => provider.connected && (agent.harness !== 'claude-code' || provider.id === 'claude'))
  return <>
    <Back label="Model" onBack={onBack} />
    <div className="no-scrollbar flex max-h-[360px] flex-col overflow-y-auto">
      {offered.map((provider) => provider.models.filter((model) => model.on).map((model) => {
        const key = modelKey({ provider: provider.id, model: model.id })
        return <Button key={key} type="button" variant="bare" className={ROW} aria-pressed={key === picked} onClick={() => update.mutate({ model: key }, { onError: toastError, onSuccess: onBack })}>
          <Glyph name={glyphOf({ provider: provider.id, model: model.id })} size={16} /><span className="min-w-0 flex-1 truncate">{model.name}</span>
          {key === picked && <I icon={Tick02Icon} size={15} className="shrink-0 text-ink" />}
        </Button>
      }))}
    </div>
    <div className="mt-1.5 border-t-[0.5px] border-hair pt-1.5">
      <Button type="button" variant="bare" className={cn(ROW, 'text-mute')} onClick={onSetUp}><I icon={PlusSignIcon} size={14} />Connect a plan or key</Button>
    </div>
  </>
}

function Channels({ agent, onBack, go }: { agent: Agent; onBack: () => void; go: (dialog: AgentDialog, detail?: string) => void }) {
  const channels = useChannels(agent.id).data ?? []
  return <>
    <Back label="Channels" onBack={onBack} />
    {ORDER.map((kind) => {
      const linked = channels.find((channel) => channel.kind === kind)
      return <Button key={kind} type="button" variant="bare" className={ROW} disabled={!agent.canEdit} onClick={() => go(kind)}>
        <Glyph name={kind} size={16} /><span className="min-w-0 flex-1 truncate">{CHANNEL_NAMES[kind]}</span>
        <span className={VALUE}>{linked ? linked.account ?? 'On' : 'Add'}<I icon={ArrowRight01Icon} size={12} /></span>
      </Button>
    })}
  </>
}

function Back({ label, onBack }: { label: string; onBack: () => void }) {
  return <Button type="button" variant="bare" className={cn(ROW, 'mb-1 font-medium')} onClick={onBack} aria-label={`Back from ${label}`}><I icon={ArrowLeft01Icon} size={15} className="text-mute" />{label}</Button>
}

function Group({ title, children }: { title?: string; children: ReactNode }) {
  return <section aria-label={title} className="mt-1.5 flex flex-col border-t-[0.5px] border-hair pt-1.5">
    {title && <h3 className="m-0 flex h-7 items-center px-2.5 text-[12px] font-medium text-mute">{title}</h3>}
    {children}
  </section>
}

function Row({ icon, label, value, more, disabled, onClick }: { icon: IconSvgElement; label: string; value?: ReactNode; more?: boolean; disabled?: boolean; onClick: () => void }) {
  return <Button type="button" variant="bare" className={ROW} disabled={disabled} onClick={onClick}>
    <I icon={icon} size={16} className="shrink-0 text-mute" /><span className="shrink-0">{label}</span>
    <span className={VALUE}>{value !== undefined && <span className="min-w-0 truncate">{value}</span>}{more && <I icon={ArrowRight01Icon} size={12} className="shrink-0" />}</span>
  </Button>
}

function Toggle({ icon, label, checked, disabled, note, onChange }: { icon: IconSvgElement; label: string; checked: boolean; disabled: boolean; note?: string; onChange: () => void }) {
  return <label className={cn(ROW, 'cursor-default hover:bg-transparent')}>
    <I icon={icon} size={16} className="shrink-0 text-mute" /><span className="min-w-0 flex-1 truncate">{label}</span>
    {note && <span className="text-[12.5px] text-mute">{note}</span>}
    <Switch checked={checked} aria-label={label} disabled={disabled} onCheckedChange={onChange} />
  </label>
}

function count(list: unknown[] | undefined) {
  return list?.length ? String(list.length) : undefined
}
