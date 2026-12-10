import { useState, type CSSProperties } from 'react'
import hut from '@/hut.svg?raw'
import mark from '@/mark.svg?raw'
import { hutArt, type Mood } from '@/lib/hut'
import { cn } from '@/lib/utils'

export function Hut({ mood, className, style }: { mood?: Mood; className?: string; style?: CSSProperties }) {
  return <span data-slot="hut" className={cn('block shrink-0 [&>svg]:block [&>svg]:size-full [&>svg]:origin-bottom [&>svg]:overflow-visible', className)} style={style} aria-hidden="true" dangerouslySetInnerHTML={{ __html: mood ? hutArt(mood) : hut }} />
}

export function Mark({ className }: { className?: string }) {
  return <span data-slot="mark" className={cn('block shrink-0 text-[#1e3a8a] dark:text-[#3a5bc7] [&>svg]:block [&>svg]:size-full', className)} aria-hidden="true" dangerouslySetInnerHTML={{ __html: mark }} />
}

export function HutMark({ website, className }: { website: string | null | undefined; className: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (!website || failed === website) return <Mark className={className} />
  return <img src={`https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&size=128&url=${encodeURIComponent(website)}`} alt="" onError={() => setFailed(website)} onLoad={(event) => { if (event.currentTarget.naturalWidth < 32) setFailed(website) }} className={cn('block shrink-0 rounded-[6px] object-contain', className)} />
}
