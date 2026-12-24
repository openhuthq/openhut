import { CODER_LOOK, type Coder } from '@openhut/common/bots/bot.ts'
import { Glyph } from '@/components/glyph'

export function CoderMark({ coder, size }: { coder: Coder; size: number }) {
  const look = CODER_LOOK[coder]
  return <span role="img" aria-label={look.name} className="flex shrink-0"><Glyph name={look.glyph} size={size} /></span>
}
