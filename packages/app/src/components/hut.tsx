import type { CSSProperties } from 'react'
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

