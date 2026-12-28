import type { ReactNode } from 'react'
import { CheckmarkCircle02Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import type { BrandName } from '@/config/brand-icons'
import { Glyph } from '@/components/glyph'
import { I } from '@/components/ui/icon'
import { usePersonName } from '@/db/people'
import { mayAnswer, outcomeOf, waitingFor } from '@/lib/asks'

export function ConnectionRow({ bot, ask, brand, name, detail, note, action }: { bot: Bot; ask: Ask; brand: BrandName; name: string; detail?: ReactNode; note?: ReactNode; action?: ReactNode }) {
  const outcome = outcomeOf({ ...ask, note: null })
  const nameOf = usePersonName()
  return <div data-ask={ask.id} className="flex min-w-0 items-start gap-2.5 px-2 py-1.5 text-caption wrap-anywhere">
    <Glyph name={brand} size={18} />
    <span className="flex min-w-0 flex-1 flex-col text-mute">
      <span><span className="font-medium text-ink">{name}</span>{typeof ask.input.agent === 'string' && ` for ${ask.input.agent}`}{detail && <> · {detail}</>}</span>
      <span>{ask.description}</span>
      {note}
    </span>
    {outcome && <span className="inline-flex items-center gap-1.5 text-mute">{ask.status === 'done' && <I icon={CheckmarkCircle02Icon} size={14} className="animate-pop text-pass" />}{outcome}</span>}
    {!outcome && (mayAnswer({ bot, ask }) ? action : <span className="text-mute">{waitingFor({ bot, ask, nameOf })}</span>)}
  </div>
}
