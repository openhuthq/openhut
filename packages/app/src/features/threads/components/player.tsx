import { useRef, useState } from 'react'
import { ArrowExpand01Icon, PauseIcon, PlayIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { I } from '@/components/ui/icon'
import { PHONE, useMedia } from '@/lib/media'
import { notice } from '@/lib/toast'
import { cn } from '@/lib/utils'

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

export function VideoThumb({ src, name, onOpen, onError }: { src: string; name: string; onOpen: () => void; onError: () => void }) {
  const phone = useMedia(PHONE)
  const [retry, setRetry] = useState(false)
  const url = retry || src.includes('#') ? src : `${src}#t=0.001`
  return <>
    <span className="thumb relative block w-fit max-w-[min(560px,100%)] overflow-hidden rounded-xl border border-hair bg-black">
      <video key={Number(retry)} src={url} aria-label={name} controls playsInline preload="metadata" className="!m-0 block h-60 w-auto max-w-full" onError={({ currentTarget }) => {
        // A metadata request can fail as the reply finishes. Retry once without the poster seek.
        const error = currentTarget.error
        if (!error || error.code === error.MEDIA_ERR_ABORTED) return
        if (retry || error.code === error.MEDIA_ERR_DECODE) onError()
        else setRetry(true)
      }} />
      {!phone && <Button data-theme="dark" variant="secondary" size="icon" round aria-label={`Open ${name}`} title={`Open ${name}`} onClick={onOpen} className="absolute top-2 right-2"><I icon={ArrowExpand01Icon} size={16} /></Button>}
    </span>
    {phone && <Button variant="quiet" size="sm" aria-label={`Open ${name}`} onClick={onOpen} className="max-w-full"><span className="truncate">{name}</span></Button>}
  </>
}

export function AudioPlayer({ src, name, onOpen, onError, className }: { src: string; name: string; onOpen?: () => void; onError: () => void; className?: string }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [length, setLength] = useState(0)
  const toggle = () => playing ? audio.current?.pause() : void audio.current?.play().catch(() => notice({ title: 'Couldn’t play this file', note: 'Download it to play it in another app.', failure: true }))
  return <span className={cn('flex h-16 w-full max-w-[560px] items-center gap-3 rounded-xl border border-hair bg-card px-4 font-sans', className)}>
    <audio ref={audio} src={src} preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)} onDurationChange={(event) => setLength(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)} onError={onError} />
    <Button size="icon" aria-label={`${playing ? 'Pause' : 'Play'} ${name}`} onClick={toggle} round><I icon={playing ? PauseIcon : PlayIcon} size={16} /></Button>
    <span className="flex min-w-0 flex-1 flex-col gap-1.5">
      <span className="flex items-baseline justify-between gap-2 leading-tight">
        {onOpen ? <Button variant="link" aria-label={`Open ${name}`} title={`Open ${name}`} onClick={onOpen} className="min-w-0 justify-start truncate">{name}</Button> : <span className="min-w-0 truncate text-sm text-ink">{name}</span>}
        <span className="shrink-0 text-xs text-mute tabular-nums">{clock(time)} / {clock(length)}</span>
      </span>
      <Slider label={`Seek ${name}`} min={0} max={length || 1} step={0.1} value={time} disabled={!length} onValueChange={(value) => {
        const at = Array.isArray(value) ? value[0] ?? 0 : value
        if (audio.current) audio.current.currentTime = at
        setTime(at)
      }} />
    </span>
  </span>
}
