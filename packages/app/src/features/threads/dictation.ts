import { useLayoutEffect, useRef, useState } from 'react'
import { openhut } from '@/lib/openhut'
import { record, VoiceTake } from './microphone'
import { problemOf, spaced, wav, type Problem } from '@/features/threads/voice'

const BARS = 200
const TRANSCRIBE_MS = 70_000

async function toWav(blob: Blob): Promise<Blob> {
  const decoded = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await blob.arrayBuffer())
  return wav(decoded.getChannelData(0))
}

async function transcribe(audio: Blob, signal: AbortSignal): Promise<string> {
  const response = await openhut.fetch({ path: '/api/transcriptions', init: { method: 'POST', signal: AbortSignal.any([signal, AbortSignal.timeout(TRANSCRIBE_MS)]), body: audio, headers: { 'content-type': 'audio/wav' } } })
  const payload: unknown = await response.json().catch(() => null)
  if (response.ok) return textOf(payload)
  throw new DictationError(problemOf({ status: response.status, payload }))
}

class DictationError extends Error {
  readonly problem: Problem

  constructor(problem: Problem) {
    super(problem)
    this.problem = problem
  }
}

function textOf(payload: unknown): string {
  return payload && typeof payload === 'object' && 'text' in payload && typeof payload.text === 'string' ? payload.text.trim() : ''
}

export function insertAt({ box, text }: { box: HTMLTextAreaElement; text: string }) {
  box.setRangeText(spaced({ before: box.value.slice(0, box.selectionStart), text, after: box.value.slice(box.selectionEnd) }), box.selectionStart, box.selectionEnd, 'end')
  box.dispatchEvent(new Event('input', { bubbles: true }))
}

export const isDictateKey = (event: { altKey: boolean; code: string; metaKey: boolean; ctrlKey: boolean }) => event.altKey && !event.metaKey && !event.ctrlKey && event.code === 'Space'

export function useDictate({ threadId, covered, onText }: { covered: boolean; threadId: string; onText: (text: string) => void }) {
  const [phase, setPhase] = useState<'idle' | 'opening' | 'recording' | 'transcribing'>('idle')
  const [levels, setLevels] = useState<number[]>([])
  const [started, setStarted] = useState(0)
  const [problem, setProblem] = useState<{ problem: Problem; audio?: Blob }>()
  const take = useRef<VoiceTake>(undefined)
  const said = useRef(onText)
  said.current = onText

  const start = async (retryAudio?: Blob) => {
    if (covered || take.current) return
    const current = new VoiceTake()
    take.current = current
    const active = () => take.current === current
    setProblem(undefined)
    let audio = retryAudio
    let opening = !audio
    try {
      if (!audio) {
        setPhase('opening')
        setLevels(Array<number>(BARS).fill(0))
        const session = await record({ current: active, onLevel: (level) => setLevels((last) => [...last.slice(1 - BARS), level]) })
        if (!session || !current.attach(session.stop)) return
        opening = false
        setStarted(Date.now())
        setPhase('recording')
        const blob = await session.done
        if (!active()) return
        setPhase('transcribing')
        audio = await toWav(blob).catch(() => undefined)
        if (!active()) return
        if (!audio) return setProblem({ problem: 'empty' })
      } else {
        setPhase('transcribing')
      }
      const captured = audio
      await current.deliver(signal => transcribe(captured, signal), (text) => {
        if (text) said.current(text)
        else setProblem({ problem: 'empty' })
      })
    } catch (error) {
      if (!active()) return
      if (opening) {
        const missing = error instanceof DOMException && error.name === 'NotFoundError'
        const opened = missing ? 'no-mic' : 'blocked'
        setProblem({ problem: isSecureContext ? opened : 'insecure' })
        return
      }
      const problem = error instanceof DictationError ? error.problem : 'failed'
      setProblem({ problem, audio: problem === 'failed' || problem === 'rate-limit' ? audio : undefined })
    } finally {
      if (active()) {
        take.current = undefined
        setPhase('idle')
      }
    }
  }

  const finish = () => {
    const current = take.current
    if (!current || covered || phase !== 'recording') return
    setPhase('transcribing')
    current.finish()
  }
  const cancel = () => {
    const current = take.current
    take.current = undefined
    setPhase('idle')
    current?.cancel()
  }
  const retry = () => { if (problem?.audio) void start(problem.audio) }
  const toggle = () => { if (phase === 'recording') finish(); else void start() }

  useLayoutEffect(() => {
    if (covered) setProblem(undefined)
    return cancel
  }, [threadId, covered])
  useLayoutEffect(() => {
    if (covered || phase === 'idle') return
    const keys = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel() }
      else if (isDictateKey(event)) { event.preventDefault(); finish() }
    }
    addEventListener('keydown', keys, true)
    return () => removeEventListener('keydown', keys, true)
  }, [phase, covered])

  return { phase, levels, started, problem: problem?.problem, canRetry: !!problem?.audio, start, finish, cancel, retry, toggle }
}
