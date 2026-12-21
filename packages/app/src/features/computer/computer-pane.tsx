import type { ReactNode } from 'react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Dot, type Tone } from '@/components/status'
import { PaneBar, PaneHead } from '@/components/window'
import { cn } from '@/lib/utils'

export const COMPUTER_PANE = 'computer'

function stateOf({ bot, browsing }: { bot: Bot; browsing: boolean }): [Tone | undefined, string] {
  if (bot.asleep) return [undefined, 'Asleep']
  if (bot.health === 'starting') return ['wait', 'Starting']
  if (bot.health === 'not_answering' || bot.health === 'setup_failed' || bot.health === 'no_seat') return ['bad', 'Not answering']
  return ['on', browsing ? 'Browsing' : 'Awake']
}

export function ComputerDot({ bot, browsing }: { bot: Bot; browsing: boolean }) {
  const [tone] = stateOf({ bot, browsing })
  return <span className="absolute top-1.5 right-1.5 grid size-2.5 place-items-center rounded-full bg-canvas"><Dot tone={tone ?? 'off'} /></span>
}

// The computer as a tab in the split: its name and status are the tab, Take over sits beside enlarge.
export function ComputerPane({ preview, headerActions, actions, sheet, bare, enlarged, tabs, onEnlarge, onClose }: { preview?: ReactNode; headerActions?: ReactNode; actions?: ReactNode; sheet?: boolean; bare?: boolean; enlarged?: boolean; tabs?: ReactNode; onEnlarge?: (enlarged: boolean) => void; onClose: () => void }) {
  return <div className="flex min-h-0 w-full flex-1 flex-col bg-card phone:bg-canvas">
    {!bare && <PaneHead sheet={sheet} tabs={tabs} title={<span className={cn('min-w-0 truncate font-medium', sheet && 'text-[17px] font-semibold')}>Computer</span>} enlarged={enlarged} onEnlarge={onEnlarge} onClose={onClose}>{headerActions}</PaneHead>}
    {!bare && actions && <PaneBar><span className="flex-1" />{actions}</PaneBar>}
    <div className={cn('flex min-h-0 flex-1 flex-col', bare ? 'bg-black' : 'overflow-y-auto', !bare && (sheet ? 'justify-center bg-[#0b0d10] p-2 [container-type:size]' : 'p-3.5'))}>{preview}</div>
  </div>
}
