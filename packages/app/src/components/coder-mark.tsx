import { CODER_LOOK, type Coder } from '@openhut/common/agents/agent.ts'
import { Glyph } from '@/components/glyph'

export function CoderMark({ coder, size }: { coder: Coder; size: number }) {
  const look = CODER_LOOK[coder]
  return <span role="img" aria-label={look.name} className="flex shrink-0" style={look.tint ? { color: look.tint } : undefined}><span className="flex [&_path]:fill-current!" style={look.tint ? undefined : { display: 'contents' }}><Glyph name={look.glyph} size={size} /></span></span>
}
