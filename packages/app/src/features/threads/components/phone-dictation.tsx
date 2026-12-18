import { useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type Ref } from 'react'
import { Button } from '@/components/ui/button'
import type { useDictate } from '@/features/threads/dictation'
import { meterLevel } from '@/features/threads/voice'
import { PhoneComposerIcon } from './phone-composer-icon'

type Voice = ReturnType<typeof useDictate>
export type Meter = { push: (level: number) => void }

// Sample the microphone without rerendering the draft or the toolbar.
function Waveform({ ref, started }: { ref: Ref<Meter>; started: number }) {
  const [levels, setLevels] = useState(() => Array<number>(64).fill(0))
  const [seconds, setSeconds] = useState(0)
  const [count, setCount] = useState(32)
  const bars = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setCount(Math.max(1, Math.floor(entry.contentRect.width / 5))))
    if (bars.current) observer.observe(bars.current)
    return () => observer.disconnect()
  }, [])
  useImperativeHandle(ref, () => ({
    push: (level) => {
      setLevels((last) => [...last.slice(1), meterLevel(level)])
      setSeconds(Math.max(0, Math.floor((Date.now() - started) / 1000)))
    },
  }), [started])
  return <>
    <span ref={bars} className="flex h-8 min-w-0 flex-1 items-center justify-between overflow-hidden">
      {levels.slice(-count).map((level, i) => <i key={i} className="mic-level h-8 w-0.5 shrink-0 rounded-full bg-current" style={{ '--i': level } as CSSProperties} />)}
    </span>
    <span className="text-xs text-mute tabular-nums">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
  </>
}

const ACTION = 'grid size-11 shrink-0 touch-manipulation place-items-center rounded-full active:opacity-70'

export function PhoneDictation({ voice, meter, empty, canSend }: { voice: Voice; meter: Ref<Meter>; empty: boolean; canSend: boolean }) {
  // Freeze the outgoing face until the reverse flip finishes, including on Cancel.
  const idle = voice.phase === 'idle'
  const [last, setLast] = useState({ phase: voice.phase, empty })
  if (!idle && (last.phase !== voice.phase || last.empty !== empty)) setLast({ phase: voice.phase, empty })
  const phase = idle ? last.phase : voice.phase
  const showSend = !(idle ? last.empty : empty)
  const recording = phase === 'recording'
  useEffect(() => {
    if (!idle || last.phase === 'idle') return
    const timer = setTimeout(() => setLast((face) => ({ ...face, phase: 'idle' })), 260)
    return () => clearTimeout(timer)
  }, [idle, last.phase])
  const label = recording ? 'Recording' : phase === 'opening' ? 'Preparing' : 'Transcribing'
  return <div data-moves data-moves-inside inert={idle} aria-hidden={idle} className="voice-side absolute inset-x-1 bottom-0.5 flex h-11 items-center text-ink">
    <Button type="button" variant="bare" className={ACTION} aria-label="Cancel recording" onMouseDown={(event) => event.preventDefault()} onClick={voice.cancel}><PhoneComposerIcon name="cancel" /></Button>
    <div role="status" aria-label={idle ? undefined : label} className="relative flex h-full min-w-0 flex-1 items-center justify-center">
      <div aria-hidden className="voice-fade absolute inset-0 flex items-center gap-2 px-1" data-hidden={!recording}>
        {phase !== 'idle' && <Waveform key={voice.started} ref={meter} started={voice.started} />}
      </div>
      <span aria-hidden className="voice-fade truncate text-sm text-mute" data-hidden={recording}>{label}</span>
    </div>
    {showSend && <Button type="button" variant="bare" aria-label="Send after transcription" disabled={!recording || !canSend} className={ACTION + ' voice-fade disabled:pointer-events-none'} data-hidden={!recording} onClick={() => voice.finish(true)}>
      <span className="grid size-[30px] place-items-center rounded-full bg-primary text-primary-foreground"><PhoneComposerIcon name="arrow" /></span>
    </Button>}
    <Button type="button" variant="bare" aria-label={empty ? 'Stop and send' : 'Stop recording'} disabled={!recording} className={ACTION} onClick={() => voice.finish(empty && canSend)}>
      <span className="relative grid size-[30px] place-items-center rounded-full text-mute">
        <span className="voice-fade absolute inset-0 grid place-items-center rounded-full bg-[#c10007]/[.04] text-[#c10007] dark:bg-[#ff6467]/[.07] dark:text-[#ff6467]" data-hidden={!recording}><PhoneComposerIcon name="stop" /></span>
        {phase !== 'idle' && <span className="voice-fade" data-hidden={recording}><PhoneComposerIcon name="spinner" /></span>}
      </span>
    </Button>
  </div>
}
