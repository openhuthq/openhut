import type { ComponentProps, ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'

const TONE = {
  on: 'bg-pass',
  wait: 'animate-blink bg-amber',
  bad: 'bg-fail',
  off: 'bg-mute-2',
  unread: 'bg-unread',
}

export type Tone = keyof typeof TONE

const DOT_SIZE = { 6: 'size-1.5', 8: 'size-2', 12: 'size-3' }

export function Dot({ tone, pulse, size = 6, className, ...props }: ComponentProps<'i'> & { tone: Tone; pulse?: boolean; size?: keyof typeof DOT_SIZE }) {
  return <i {...props} className={cn('block shrink-0 rounded-full', DOT_SIZE[size], TONE[tone], pulse && 'animate-blink', className)} />
}

export function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 text-sm text-ink"><Dot tone={tone} />{children}</span>
}

export function Busy({ label }: { label: string }) {
  return <Button disabled><Spinner />{label}</Button>
}

export function Loading() {
  return <p role="status" className="m-0 flex items-center gap-2 p-5 text-sm text-mute"><Spinner />Loading…</p>
}
