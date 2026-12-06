import { Creature } from '@/components/creature'

const AGENTS = [
  { id: 'ops', name: 'Ops', line: 'Summarised yesterday’s deploys' },
  { id: 'support', name: 'Support', line: 'Answers customers in #support' },
  { id: 'growth', name: 'Growth', line: 'Posts the weekly pipeline report' },
]

const SAID = [
  { mine: true, text: 'Summarise yesterday’s deploys for the team.' },
  { mine: false, text: 'Four deploys went out yesterday, all green. The billing fix reached everyone at 14:20, and the search change is behind a flag for now. I posted the summary in #eng.' },
  { mine: true, text: 'Thanks. Remind me Friday to turn the flag on.' },
  { mine: false, text: 'Done. I’ll ask you Friday at 10:00.' },
]

export function SampleProduct() {
  return <div aria-hidden className="pointer-events-none absolute inset-0 flex bg-sidebar text-left select-none">
    <aside className="flex w-[260px] shrink-0 flex-col gap-1 px-3 pt-16">
      <div className="mb-6 flex flex-col items-center gap-2">
        <Creature id="chief" size={56} />
        <span className="text-[13px] text-ink">Chief of Staff</span>
      </div>
      {AGENTS.map((agent, index) => <div key={agent.id} className={index === 0 ? 'flex items-center gap-3 rounded-xl bg-picked p-2.5' : 'flex items-center gap-3 p-2.5'}>
        <Creature id={agent.id} size={36} />
        <span className="flex min-w-0 flex-col text-[13px]/[18px]"><span className="text-ink">{agent.name}</span><span className="truncate text-mute">{agent.line}</span></span>
      </div>)}
    </aside>
    <main className="m-2 flex min-w-0 flex-1 flex-col rounded-2xl bg-canvas px-10 pt-16 pb-8">
      <div className="mx-auto flex w-full max-w-[680px] flex-1 flex-col gap-6 text-[15px]/[24px]">
        {SAID.map((said) => said.mine
          ? <p key={said.text} className="m-0 self-end rounded-2xl bg-soft px-4 py-2.5 text-ink">{said.text}</p>
          : <p key={said.text} className="m-0 text-body">{said.text}</p>)}
      </div>
      <div className="mx-auto h-28 w-full max-w-[680px] rounded-2xl border border-hair" />
    </main>
  </div>
}
