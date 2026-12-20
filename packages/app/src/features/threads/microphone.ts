const CAP = 300_000

export async function record({ current, onLevel }: { current: () => boolean; onLevel: (level: number) => void }) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const release = () => { for (const track of stream.getTracks()) track.stop() }
  // The permission prompt can outlive this composer or even the next take.
  if (!current()) return release()

  let context: AudioContext | undefined
  try {
    const recorder = new MediaRecorder(stream)
    const parts: Blob[] = []
    recorder.ondataavailable = (event) => parts.push(event.data)
    recorder.start()
    context = new AudioContext()
    const analyser = context.createAnalyser()
    context.createMediaStreamSource(stream).connect(analyser)
    void context.resume()
    const samples = new Uint8Array(analyser.fftSize)
    const tick = setInterval(() => { analyser.getByteTimeDomainData(samples); onLevel(Math.max(...samples) / 128 - 1) }, 80)

    let stopped = false
    const stop = () => {
      if (stopped) return
      stopped = true
      clearInterval(tick)
      clearTimeout(cap)
      try { if (recorder.state !== 'inactive') recorder.stop() } finally { release() }
    }
    const cap = setTimeout(stop, CAP)
    const done = new Promise<Blob>((resolve) => {
      recorder.onstop = () => {
        stop() // The input device can also end the recording.
        // Stop capture on tap, but keep audio graph teardown out of the tap handler.
        void context?.close()
        resolve(new Blob(parts, { type: recorder.mimeType }))
      }
    })
    return { done, stop }
  } catch (error) {
    release()
    void context?.close()
    throw error
  }
}

// A take belongs to one uninterrupted foreground session. A later return to
// this chat must never make an old permission prompt or transcript valid.
export class VoiceTake {
  readonly controller = new AbortController()
  private stop?: () => void
  private send = false

  attach(stop: () => void) {
    if (this.controller.signal.aborted) { stop(); return false }
    this.stop = stop
    return true
  }

  finish(send: boolean) {
    if (!this.stop) return
    this.send = send
    const stop = this.stop
    this.stop = undefined
    stop()
  }

  cancel() {
    this.controller.abort()
    this.finish(false)
  }

  async deliver(transcribe: (signal: AbortSignal) => Promise<string>, receive: (text: string, send: boolean) => void) {
    const { signal } = this.controller
    if (signal.aborted) return
    const text = await transcribe(signal)
    if (!signal.aborted) receive(text, this.send)
  }
}
