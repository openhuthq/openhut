import { useState, type CSSProperties } from 'react'
import { Creature } from './creature'
import { markSvg } from '@openhut/common/brand/mark.ts'
import { hutStates, type Mood } from '@/lib/hut'
import { cn } from '@/lib/utils'

export function Hut({ mood, className, style }: { mood?: Mood; className?: string; style?: CSSProperties }) {
  return <span data-slot="hut" className={cn('block shrink-0', className)} style={style} aria-hidden="true">
    <Creature id="egghead" state={hutStates[mood ?? 'idle']} />
  </span>
}

const mark = markSvg('currentColor')

export function Mark({ className }: { className?: string }) {
  return <span data-slot="mark" className={cn('block shrink-0 text-primary dark:text-action [&>svg]:block [&>svg]:size-full', className)} aria-hidden="true" dangerouslySetInnerHTML={{ __html: mark }} />
}

export function HutMark({ website, className }: { website: string | null | undefined; className: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (!website || failed === website) return <Mark className={className} />
  return <img src={`https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&size=128&url=${encodeURIComponent(website)}`} alt="" onError={() => setFailed(website)} onLoad={(event) => { if (event.currentTarget.naturalWidth < 32) setFailed(website) }} className={cn('block shrink-0 rounded-[6px] object-contain', className)} />
}
