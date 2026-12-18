export type Problem = 'blocked' | 'no-mic' | 'no-key' | 'no-credits' | 'rejected-key' | 'rate-limit' | 'failed' | 'empty'

export function wav(pcm: Float32Array): Blob {
  const view = new DataView(new ArrayBuffer(44 + pcm.length * 2))
  const text = (offset: number, value: string) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + pcm.length * 2, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 16000, true)
  view.setUint32(28, 32000, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, pcm.length * 2, true)
  pcm.forEach((sample, index) => view.setInt16(44 + index * 2, Math.max(-1, Math.min(1, sample)) * 0x7fff, true))
  return new Blob([view], { type: 'audio/wav' })
}

export function problemOf({ status, payload }: { status: number; payload: unknown }): Problem {
  const reason = payload && typeof payload === 'object' && 'reason' in payload ? payload.reason : undefined
  if (reason === 'no-key' || reason === 'no-credits' || reason === 'rejected-key' || reason === 'rate-limit') return reason
  if (status === 409) return 'no-key'
  if (status === 402) return 'no-credits'
  if (status === 429) return 'rate-limit'
  return 'failed'
}

export function spaced({ before, text, after }: { before: string; text: string; after: string }): string {
  return `${before && !/\s$/.test(before) ? ' ' : ''}${text}${after && !/^\s/.test(after) ? ' ' : ''}`
}

// Map peak amplitude above the -60 dB noise floor to the phone meter.
export function meterLevel(peak: number) {
  return Math.sqrt(Math.max(0, Math.min(1, (peak - 0.001) / 0.999)))
}
