import { useState } from 'react'
import { decepticon } from '@openhut/common/security-demo/executors/decepticon.ts'
import { strix } from '@openhut/common/security-demo/executors/strix.ts'
import { Creature } from '@/components/creature'
import { StatusMark } from '@/components/status-mark'
import { Button } from '@/components/ui/button'
import { Dialog, DialogHead } from '@/components/ui/dialog'
import { templateLook } from '@/lib/face'
import { cn } from '@/lib/utils'

const examples = [decepticon, strix]
const steps = ['Ask', 'Finding', 'Fix', 'Approval', 'Recheck', 'Decision', 'Summary']

export function SecurityDemo({ onClose }: { onClose: () => void }) {
  const [runs, setRuns] = useState(() => examples.map(create => create()))
  const [selected, select] = useState(0)
  const [activity, showActivity] = useState(false)
  const run = runs[selected]!
  const history = run.view()
  const card = history.at(-1)!
  const evidence = card.timeline ?? card.comparison
  const step = steps.indexOf(card.step)
  const actions = Object.entries(card.choices)

  function choose(action: string) {
    run.act(action)
    setRuns([...runs])
  }

  function restart() {
    setRuns(runs.map((entry, index) => index === selected ? examples[index]!() : entry))
    showActivity(false)
  }

  return <Dialog onClose={onClose} phoneTitle="Security review demo" className="max-w-3xl">
    <DialogHead title="Security review demo" subtitle="Simulated review. No scans run and no code changes." onClose={onClose} />
    <div className="flex flex-col gap-3 px-5 py-3 phone:px-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 rounded-lg bg-soft p-1" role="group" aria-label="Choose a demo">
          {runs.map((entry, i) => <Button key={entry.name} aria-pressed={selected === i} variant={selected === i ? 'float' : 'ghost'} onClick={() => select(i)}>{entry.name}</Button>)}
        </div>
        <span className="text-caption text-mute">Acme · {run.subject}</span>
      </div>
      <ol className="m-0 grid list-none grid-cols-7 p-0 gap-1 text-center text-xs phone:hidden">
        {steps.map((name, i) => <li key={name} aria-current={step === i ? 'step' : undefined}
          className={cn('border-t-2 pt-1.5 text-mute', i < step ? 'border-pass' : i === step ? 'border-ink font-medium text-ink' : 'border-hair')}>{name}</li>)}
      </ol>
      <div className="flex flex-col gap-3" aria-live="polite">
        <div className="max-w-[85%] self-end rounded-xl rounded-br-sm bg-primary px-3 py-2 text-primary-foreground">{card.prompt}</div>
        <div className="flex items-start gap-2.5">
          <Creature look={templateLook('release-notes')} size={32} still />
          <div className="min-w-0 space-y-1">
            <div className="text-sm font-medium">Release <span className="ml-1 text-caption font-normal text-mute">{card.step} · {step + 1} of {steps.length}</span></div>
            <div>{card.reply}</div>
          </div>
        </div>
        <div className="rounded-xl border border-hair px-4 py-2.5 text-sm sm:ml-10">
          <div className="flex items-center gap-2 font-medium">
            <StatusMark mark={card.tone === 'green' ? 'review' : card.tone === 'grey' ? 'todo' : 'needs'} />
            {card.title}
          </div>
          <div className="mt-1 mb-2 text-caption text-mute">{card.status}</div>
          {evidence && <div className="mb-2 flex gap-2 phone:flex-col">
            {evidence.map(([label, value]) => <div key={label} className="flex-1 rounded-lg bg-soft px-3 py-2">
              <div className="text-caption text-mute">{label}</div><div className="font-medium">{value}</div>
            </div>)}
          </div>}
          <dl>{card.rows.map(([label, value]) => <div key={label} className="grid grid-cols-[25%_1fr] gap-3 border-t border-hair py-1.5 last:pb-0 phone:grid-cols-1 phone:gap-0">
            <dt className="text-mute">{label}</dt><dd className="wrap-anywhere">{value}</dd>
          </div>)}</dl>
          {card.details && <details key={run.name + card.step} className="mt-3 text-caption text-mute"><summary className="cursor-pointer">View details</summary><div className="mt-2">{card.details}</div></details>}
        </div>
        <div className="flex flex-wrap gap-2 sm:ml-10">
          {actions.map(([action, label], i) => <Button key={action} variant={i === 0 ? 'default' : 'secondary'} onClick={() => choose(action)}>{label}</Button>)}
          {!actions.length && <Button onClick={() => select(1 - selected)}>Try {runs[1 - selected]!.name}</Button>}
        </div>
      </div>
      <div className="border-t border-hair pt-2">
        <div className="flex justify-between">
          <Button variant="quiet" aria-expanded={activity} onClick={() => showActivity(!activity)}>{activity ? 'Hide activity' : 'Activity'} · {history.length}</Button>
          <Button variant="quiet" onClick={restart}>Restart</Button>
        </div>
        {activity && <ol className="list-inside list-decimal space-y-1 px-2 pt-2 text-sm text-mute">{history.map((entry, i) => <li key={i}>{entry.event}</li>)}</ol>}
      </div>
    </div>
  </Dialog>
}
