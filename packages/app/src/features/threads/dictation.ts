import { useEffect, useRef, useState } from 'react'
import { openhut } from '@/lib/openhut'
import { record } from './microphone'
import { problemOf, spaced, wav, type Problem } from '@/features/threads/voice'

const BARS = 200

export async function toWav(blob: Blob): Promise<Blob> {
  const decoded = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await blob.arrayBuffer())
  return wav(decoded.getChannelData(0))
}

export async function transcribe(audio: Blob, signal: AbortSignal): Promise<string> {
  const response = await openhut.fetch({ path: '/api/transcriptions', init: { method: 'POST', signal, body: audio, headers: { 'content-type': 'audio/wav' } } })
  const payload: unknown = await response.json().catch(() => null)
  if (response.ok) return textOf(payload)
  throw new DictationError(problemOf({ status: response.status, payload }))
}

export class DictationError extends Error {
  readonly problem: Problem

  constructor(problem: Problem) {
    super(problem)
    this.problem = problem
  }
}

function textOf(payload: unknown): string {
  return payload && typeof payload === 'object' && 'text' in payload && typeof payload.text === 'string' ? payload.text.trim() : ''
}

export function insertAt({ box, text, notify = true }: { box: HTMLTextAreaElement; text: string; notify?: boolean }) {
  box.setRangeText(spaced({ before: box.value.slice(0, box.selectionStart), text, after: box.value.slice(box.selectionEnd) }), box.selectionStart, box.selectionEnd, 'end')
  if (notify) box.dispatchEvent(new Event('input', { bubbles: true }))
}

export const isDictateKey = (event: { altKey: boolean; code: string; metaKey: boolean; ctrlKey: boolean }) => event.altKey && !event.metaKey && !event.ctrlKey && event.code === 'Space'

type Take = { controller: AbortController; stop?: () => void; send?: boolean }

export function useDictate({ threadId, onText, onLevel }: { threadId: string; onText: (text: string, send: boolean) => void; onLevel?: (level: number) => void }) {
  const [phase, setPhase] = useState<'idle' | 'opening' | 'recording' | 'transcribing'>('idle')
  const [levels, setLevels] = useState<number[]>([])
  const [started, setStarted] = useState(0)
  const [problem, setProblem] = useState<{ problem: Problem; audio?: Blob }>()
  const take = useRef<Take>(undefined)
  const said = useRef(onText)
  said.current = onText

  const start = async (retryAudio?: Blob) => {
    if (take.current) return
    const current: Take = { controller: new AbortController() }
    take.current = current
    const active = () => take.current === current
    setProblem(undefined)
    let audio = retryAudio
    let opening = !audio
    try {
      if (!audio) {
        setPhase('opening')
        if (!onLevel) setLevels(Array<number>(BARS).fill(0))
        const session = await record({ current: active, onLevel: onLevel ?? ((level) => setLevels((last) => [...last.slice(1 - BARS), level])) })
        if (!session) return
        opening = false
        current.stop = session.stop
        setStarted(Date.now())
        setPhase('recording')
        const blob = await session.done
        if (!active()) return
        setPhase('transcribing')
        audio = await toWav(blob)
        if (!active()) return
      } else {
        setPhase('transcribing')
      }
      const text = await transcribe(audio, current.controller.signal)
      if (!active()) return
      if (text) said.current(text, !!current.send)
      else setProblem({ problem: 'empty' })
    } catch (error) {
      if (!active()) return
      if (opening) {
        setProblem({ problem: error instanceof DOMException && error.name === 'NotFoundError' ? 'no-mic' : 'blocked' })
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

  const finish = (send = false) => {
    const current = take.current
    if (!current?.stop) return
    setPhase('transcribing')
    current.send = send
    current.stop()
    current.stop = undefined
  }
  const cancel = () => {
    const current = take.current
    take.current = undefined
    setPhase('idle')
    current?.controller.abort()
    current?.stop?.()
  }
  const retry = () => { if (problem?.audio) void start(problem.audio) }
  const toggle = () => { if (phase === 'recording') finish(); else void start() }

  useEffect(() => () => cancel(), [threadId])
  useEffect(() => {
    if (phase === 'idle') return
    const keys = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel() }
      else if (isDictateKey(event)) { event.preventDefault(); finish() }
    }
    addEventListener('keydown', keys, true)
    return () => removeEventListener('keydown', keys, true)
  }, [phase])

  return { phase, levels, started, problem: problem?.problem, canRetry: !!problem?.audio, start, finish, cancel, retry, toggle }
}
