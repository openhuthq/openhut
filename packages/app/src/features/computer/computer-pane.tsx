import type { ReactNode } from 'react'
import { ComputerRemoveIcon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Dot, type Tone } from '@/components/status'
import { Feedback } from '@/components/feedback'
import { Button } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { PaneBar, PaneHead } from '@/components/window'
import { useUpdateBot } from '@/db/bots'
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

export function ComputerEmpty({ bot }: { bot: Bot }) {
  const update = useUpdateBot(bot.id)
  return <section className="m-auto flex w-full max-w-sm flex-col items-center gap-3 p-6 text-center text-ink">
    <I icon={ComputerRemoveIcon} size={32} className="text-mute" />
    <div className="flex flex-col gap-1">
      <strong className="text-base font-medium text-ink">Browser is turned off</strong>
      <p className="m-0 text-sm text-mute">{bot.canEdit ? `Turn on Browser so ${bot.name} can open web pages and you can watch or take over here.` : `Ask an editor to turn on Browser for ${bot.name}.`}</p>
    </div>
    {bot.canEdit && !bot.computer && <Button size="sm" variant="secondary" disabled={update.isPending} onClick={() => update.mutate({ browser: true })}>{update.isPending ? 'Turning on…' : 'Turn on Browser'}</Button>}
    <Feedback error={update.error} message="Couldn’t turn on Browser. Try again." />
  </section>
}

export function ComputerPane({ preview, headerActions, actions, sheet, bare, enlarged, tabs, onEnlarge, onClose }: { preview?: ReactNode; headerActions?: ReactNode; actions?: ReactNode; sheet?: boolean; bare?: boolean; enlarged?: boolean; tabs?: ReactNode; onEnlarge?: (enlarged: boolean) => void; onClose: () => void }) {
  return <div className="flex min-h-0 w-full flex-1 flex-col bg-card phone:bg-canvas">
    {!bare && <PaneHead sheet={sheet} tabs={tabs} title={<span className={cn('min-w-0 truncate font-medium', sheet && 'text-[17px] font-semibold')}>Computer</span>} enlarged={enlarged} onEnlarge={onEnlarge} onClose={onClose}>{headerActions}</PaneHead>}
    {!bare && actions && <PaneBar><span className="flex-1" />{actions}</PaneBar>}
    <div className={cn('flex min-h-0 flex-1 flex-col overflow-hidden', bare ? 'bg-black' : sheet ? 'bg-[#0b0d10] p-1.5 [container-type:size]' : 'p-2')}>{preview}</div>
  </div>
}
