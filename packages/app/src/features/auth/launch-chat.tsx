import type { ReactNode } from 'react'
import { File01Icon } from '@hugeicons/core-free-icons'
import { Creature } from '@/components/creature'
import { Icon } from '@/components/ui/icon'
import { lookFor } from '@/lib/face'
import { cn } from '@/lib/utils'

const TRIO = [
  { head: 'mimo', place: 'size-16 -mt-7 [animation-delay:.25s]', float: '[animation-duration:3.4s]' },
  { head: 'vesper', place: 'size-28 [animation-delay:.1s]', float: '[animation-duration:4.2s]' },
  { head: 'fig', place: 'size-16 mt-5 [animation-delay:.4s]', float: '[animation-duration:2.9s]' },
]

const SAID: { name: string; head?: string; text: string; file?: string }[] = [
  { name: 'Dana', text: 'Launch is Thursday. Who’s in?' },
  { name: 'Mimo', head: 'mimo', text: 'Me. The announcement is written.', file: 'Announcement' },
  { name: 'Fig', head: 'fig', text: 'I found three venues. The second one has parking.' },
  { name: 'Vesper', head: 'vesper', text: 'I’ll nudge everyone on Monday at 9:00.' },
  { name: 'Dana', text: 'Best coworkers I’ve had.' },
]

export function BotTrio() {
  return <div aria-hidden className="flex h-28 items-center justify-center gap-5">
    {TRIO.map(({ head, place, float }) => <div key={head} data-moves className={cn('shrink-0 animate-arrive', place)}>
      <div data-moves className={cn('size-full animate-float', float)}><Creature look={lookFor(head, head)} /></div>
    </div>)}
  </div>
}

export function LaunchChat({ wide }: { wide: boolean }) {
  if (!wide) return <BotTrio />
  return <div aria-hidden className="flex w-[520px] max-w-full flex-col rounded-xl border border-hair bg-card shadow-lift">
    <div className="flex h-13 items-center gap-1.5 border-b border-hair px-5 text-base font-semibold">
      <span className="font-normal text-mute">#</span><span className="flex-1">launch</span>
      {['mimo', 'fig', 'vesper'].map((head) => <Creature key={head} look={lookFor(head, head)} size={26} />)}
    </div>
    <div className="flex flex-col gap-5 p-5">
      {SAID.map(({ name, head, text, file }, index) => <div key={text} className="flex animate-arrive gap-3 text-base/[22px]" style={{ animationDelay: `${.2 + index * .6}s` }}>
        <Sender head={head}>{name}</Sender>
        <div className="min-w-0 flex-1">
          <div className="text-caption font-semibold">{name}</div>
          {text}
          {file && <span className="mt-2 flex h-9 w-fit items-center gap-2 rounded-lg border border-hair px-3 text-caption font-medium"><Icon icon={File01Icon} size={16} className="text-hue-violet" />{file}</span>}
        </div>
      </div>)}
    </div>
    <div className="mx-5 mb-5 flex h-11 items-center rounded-lg border border-hair px-4 text-base text-mute">Message #launch</div>
  </div>
}

function Sender({ head, children }: { head?: string; children: ReactNode }) {
  if (head) return <Creature look={lookFor(head, head)} size={36} />
  return <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-sm font-semibold text-canvas">{String(children).slice(0, 1)}</span>
}
