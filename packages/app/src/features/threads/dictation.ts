import { useEffect, useRef, useState } from 'react'
import { openhut } from '@/lib/openhut'
import { problemOf, spaced, wav, type Problem } from '@/features/threads/voice'

const CAP = 300_000
const BARS = 200



export async function record(onLevel: (level: number) => void) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const recorder = new MediaRecorder(stream)
  const parts: Blob[] = []
  recorder.ondataavailable = (event) => parts.push(event.data)
  const context = new AudioContext()
  const analyser = context.createAnalyser()
  context.createMediaStreamSource(stream).connect(analyser)
  void context.resume()
  const samples = new Uint8Array(analyser.fftSize)
  const tick = setInterval(() => { analyser.getByteTimeDomainData(samples); onLevel(Math.max(...samples) / 128 - 1) }, 80)
  const done = new Promise<Blob>((resolve) => { recorder.onstop = () => resolve(new Blob(parts, { type: recorder.mimeType })) })
  const stop = () => {
    clearInterval(tick)
    clearTimeout(cap)
    if (recorder.state !== 'inactive') recorder.stop()
    stream.getTracks().forEach((track) => track.stop())
    if (context.state !== 'closed') void context.close()
  }
  const cap = setTimeout(stop, CAP)
  recorder.start()
  return { done, stop }
}

export async function toWav(blob: Blob): Promise<Blob> {
  const decoder = new AudioContext()
  const source = await decoder.decodeAudioData(await blob.arrayBuffer()).finally(() => decoder.close())
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(source.duration * 16000)), 16000)
  const node = offline.createBufferSource()
  node.buffer = source
  node.connect(offline.destination)
  node.start()
  return wav((await offline.startRendering()).getChannelData(0))
}

export async function transcribe(audio: Blob): Promise<string> {
  const response = await openhut.fetch({ path: '/api/transcriptions', init: { method: 'POST', body: audio, headers: { 'content-type': 'audio/wav' } } })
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

export function insertAt({ box, text }: { box: HTMLTextAreaElement; text: string }) {
  box.setRangeText(spaced({ before: box.value.slice(0, box.selectionStart), text, after: box.value.slice(box.selectionEnd) }), box.selectionStart, box.selectionEnd, 'end')
  box.dispatchEvent(new Event('input', { bubbles: true }))
}

export const isDictateKey = (event: { altKey: boolean; code: string; metaKey: boolean; ctrlKey: boolean }) => event.altKey && !event.metaKey && !event.ctrlKey && event.code === 'Space'

export function useDictate({ onText }: { onText: (text: string) => void }) {
  const [phase, setPhase] = useState<'idle' | 'recording' | 'transcribing'>('idle')
  const [levels, setLevels] = useState<number[]>([])
  const [started, setStarted] = useState(0)
  const [problem, setProblem] = useState<{ problem: Problem; audio?: Blob }>()
  const take = useRef<{ stop: () => void; cancelled: boolean }>(undefined)
  const opening = useRef(false)
  const said = useRef(onText)
  said.current = onText

  const send = async (audio: Blob) => {
    setProblem(undefined)
    setPhase('transcribing')
    try {
      const text = await transcribe(audio)
      if (text) said.current(text)
      else setProblem({ problem: 'empty' })
    } catch (error) {
      const problem = error instanceof DictationError ? error.problem : 'failed'
      setProblem({ problem, audio: problem === 'failed' || problem === 'rate-limit' ? audio : undefined })
    } finally {
      setPhase('idle')
    }
  }

  const start = async () => {
    if (phase !== 'idle' || opening.current) return
    opening.current = true
    setProblem(undefined)
    setLevels(Array<number>(BARS).fill(0))
    let session: Awaited<ReturnType<typeof record>>
    try {
      session = await record((level) => setLevels((last) => [...last.slice(1 - BARS), level]))
    } catch (error) {
      setProblem({ problem: error instanceof DOMException && error.name === 'NotFoundError' ? 'no-mic' : 'blocked' })
      return
    } finally {
      opening.current = false
    }
    const current = { stop: session.stop, cancelled: false }
    take.current = current
    setStarted(Date.now())
    setPhase('recording')
    const blob = await session.done
    take.current = undefined
    if (current.cancelled) return setPhase('idle')
    setPhase('transcribing')
    let audio: Blob
    try {
      audio = await toWav(blob)
    } catch {
      setPhase('idle')
      return setProblem({ problem: 'failed' })
    }
    await send(audio)
  }

  const finish = () => {
    if (!take.current) return
    setPhase('transcribing')
    take.current.stop()
  }
  const cancel = () => {
    if (!take.current) return
    take.current.cancelled = true
    take.current.stop()
  }
  const retry = () => { if (problem?.audio) void send(problem.audio) }
  const toggle = () => { if (phase === 'recording') finish(); else void start() }

  useEffect(() => () => cancel(), [])
  useEffect(() => {
    if (phase !== 'recording') return
    const keys = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel() }
      else if (isDictateKey(event)) { event.preventDefault(); finish() }
    }
    addEventListener('keydown', keys, true)
    return () => removeEventListener('keydown', keys, true)
  }, [phase])

  return { phase, levels, started, problem: problem?.problem, canRetry: !!problem?.audio, start, finish, cancel, retry, toggle }
}
