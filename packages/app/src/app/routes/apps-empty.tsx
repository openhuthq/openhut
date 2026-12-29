import { useEffect, type ReactNode } from 'react'
import { CloudServerIcon, Database01Icon, SquareLock02Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Face } from '@/components/bot-face'
import { Glyph } from '@/components/glyph'
import { connectCloudflare } from '@/components/team-app-card'
import { Button } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { botPath } from '@/config/paths'
import { startDraft } from '@/features/threads'
import { cn } from '@/lib/utils'

const VALUES = [[SquareLock02Icon, 'Only people you pick can open it'], [Database01Icon, 'Data stays in your account'], [CloudServerIcon, 'No servers to run']] as const
const TOOLS = [['claude', 'Claude Code'], ['t3code', 'T3 Code'], ['codex', 'Codex']] as const

export const askForApp = (botId: string) => startDraft({ threadId: botId, text: 'Make us an app that ' })

export function AppsEmpty({ bots, admin, connected }: { bots: Bot[]; admin: boolean; connected: boolean }) {
  const [bot] = bots
  useEffect(() => { document.getElementById(history.state?.left)?.focus({ preventScroll: true }) }, [])
  const toChat = (id: string) => ({ id, href: botPath({ botId: bot.id }), onClick: () => { askForApp(bot.id); history.replaceState({ ...history.state, left: id }, '') } })
  return <div data-slot="empty-state" className="m-auto flex w-full flex-col items-center overflow-x-clip px-8 py-10 text-center phone:px-4 phone:pt-6">
    <Drawing bots={bots} />
    <h2 className="m-0 mt-10 text-[32px]/[38px] font-semibold tracking-[-.03em] text-balance phone:mt-8 phone:text-[28px]/[34px]">Apps for your team</h2>
    <p className="m-0 mt-3 text-base text-balance text-mute">Say what you need, try the draft here, then publish it to your own Cloudflare account.</p>
    <ul className="m-0 mt-5 flex list-none flex-wrap justify-center gap-x-6 gap-y-2 p-0 text-sm font-medium">
      {VALUES.map(([icon, value]) => <li key={value} className="flex items-center gap-2"><I icon={icon} size={16} className="text-mute" />{value}</li>)}
    </ul>
    <div className="mt-7 flex w-fit flex-col gap-2 phone:w-full">
      {bot && <Button size="block" {...toChat('ask-for-app')}>Ask {bot.name} for an app</Button>}
      {admin && !connected && <Button size="block" variant="ghost" onClick={connectCloudflare}><Glyph name="cloudflare" size={20} />Connect Cloudflare to publish</Button>}
      {connected && !bot && <Button size="block" href="/settings/mcp">Connect a coding app</Button>}
    </div>
    <div className="mt-9 flex items-center gap-1 text-caption text-mute phone:mt-6 phone:gap-0">
      <span className="mr-1.5">Build with any agent</span>
      {bot && <Button variant="ghost" size="icon" {...toChat('your-bots')} aria-label="Your bots" title="Your bots"><Face bot={bot} size={22} state="idle" still /></Button>}
      {TOOLS.map(([glyph, name]) => <Button key={name} variant="ghost" size="icon" href="/settings/mcp" aria-label={name} title={name}><Glyph name={glyph} size={18} /></Button>)}
    </div>
  </div>
}

function Drawing({ bots }: { bots: Bot[] }) {
  const [middle, left, right] = bots
  return <div aria-hidden className="group @container relative h-[300px] w-full origin-top text-left text-white select-none [--out:min(258px,50cqw_-_40px)] motion-safe:hover:[--out:min(272px,50cqw_-_26px)] phone:-mb-15 phone:scale-80 phone:[--out:50cqw]">
    <Window bot={left} address="launch.yourteam.com" className="top-9 -translate-x-[calc(50%+var(--out))] -rotate-6 motion-safe:group-hover:-rotate-8">
      <Title icon={<ChecklistIcon />}>Launch checklist</Title>
      <span className="mt-4 mb-2 block h-1 overflow-hidden rounded-full bg-white/18"><span className="block h-full w-2/3 rounded-full bg-white" /></span>
      {['Pricing page', 'Email to customers', 'Press list'].map((each, index) => <span key={each} className="flex items-center gap-2.5 border-b border-white/14 py-2 text-xs last:border-0">
        <span className={cn('grid size-3.5 place-items-center rounded-full border border-white/50', index < 2 && 'border-white bg-white')}>{index < 2 && <svg viewBox="0 0 12 12" className="size-2.5"><path d="M3 6.2 5.2 8.4 9 4" fill="none" stroke="#000" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>}</span>
        <span className={cn(index < 2 && 'text-white/60')}>{each}</span>
      </span>)}
    </Window>
    <Window bot={right} address="signups.yourteam.com" className="top-9 translate-x-[calc(-50%+var(--out))] rotate-6 motion-safe:group-hover:rotate-8">
      <Title icon={<SignupsIcon />}>Signups this week</Title>
      <span className="mt-3 block text-[40px]/none font-bold tabular-nums">214</span>
      <span className="mt-4 flex h-16 items-end gap-1.5">{['h-1/3', 'h-1/2', 'h-2/5', 'h-3/5', 'h-3/4', 'h-2/3', 'h-full'].map((each, index) => <span key={index} className={cn('flex-1 rounded-xs bg-white/28', index === 6 && 'bg-white', each)} />)}</span>
    </Window>
    <Window bot={middle} address="refunds.yourteam.com" front className="top-12 -translate-x-1/2 motion-safe:group-hover:-translate-y-1">
      <Title icon={<RefundIcon />}>Refund desk</Title>
      <span className="mt-2 block">{[['Charged twice', '$260'], ['Arrived damaged', '$48'], ['Wrong size', '$72']].map(([why, amount]) => <span key={why} className="flex items-center gap-3 border-b border-white/14 py-2.5 text-xs last:border-0">
        <span className="flex-1">{why}</span><span className="tabular-nums">{amount}</span>
        <span className="rounded-full border border-white/80 px-2.5 py-1 text-[10px]/none font-bold tracking-wider uppercase">Refund</span>
      </span>)}</span>
    </Window>
  </div>
}

function Window({ bot, address, front, className, children }: { bot?: Bot; address: string; front?: boolean; className: string; children: ReactNode }) {
  return <div className={cn('absolute left-1/2 transition-[translate,rotate] duration-300 ease-(--ease-spring)', front ? 'w-[300px]' : 'w-[240px]', className)}>
    {bot && <Face bot={bot} size={front ? 72 : 56} state="idle" className={cn('absolute! left-1/2 -translate-x-1/2', front ? '-top-12' : '-top-9')} />}
    <div className={cn('relative overflow-hidden rounded-xl border border-white/16 bg-black shadow-pop', !front && 'h-[222px]')}>
      <span className="flex items-center justify-center gap-1.5 bg-white/10 py-2 text-xs/4 text-white/80"><I icon={SquareLock02Icon} size={12} />{address}</span>
      <div className="p-4">{children}</div>
    </div>
  </div>
}

function Title({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return <span className="flex items-center gap-2.5 text-caption font-bold tracking-wide whitespace-nowrap uppercase">{icon}{children}</span>
}

function RefundIcon() {
  return <svg viewBox="0 0 100 100" className="size-7 rounded-md">
    <path fill="#d9480f" d="M0 0h100v100H0z" />
    <path d="M28 24h44v52l-7.3-6-7.4 6-7.3-6-7.3 6-7.4-6-7.3 6z" fill="#fff" stroke="#fff" strokeWidth="4" strokeLinejoin="round" />
    <path d="M45 34l-7.5 7.5 7.5 7.5M38.5 41.5h15a9 9 0 0 1 0 18h-8.5" fill="none" stroke="#d9480f" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}

function ChecklistIcon() {
  return <svg viewBox="0 0 100 100" className="size-7 rounded-md">
    <path fill="#1d2b4f" d="M0 0h100v100H0z" />
    <path d="M30 28h40a4 4 0 0 1 4 4v42a4 4 0 0 1-4 4H30a4 4 0 0 1-4-4V32a4 4 0 0 1 4-4zM40 20h20v14H40z" fill="#fff" />
    <path d="M38 55l9 9 16-18" fill="none" stroke="#1d2b4f" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}

function SignupsIcon() {
  return <svg viewBox="0 0 100 100" className="size-7 rounded-md">
    <path fill="#0b7a53" d="M0 0h100v100H0z" />
    <circle cx="44" cy="36" r="13" fill="#fff" />
    <path d="M22 76c0-14 9-22 22-22s22 8 22 22z" fill="#fff" />
    <path d="M74 38v18M65 47h18" stroke="#fff" strokeWidth="7" strokeLinecap="round" />
  </svg>
}
