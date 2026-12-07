import type { FormEvent, ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/error-note'
import { Hut } from '@/components/hut'
import { SampleProduct } from '@/components/sample-product'
import { formError } from '@/lib/api-client'
import type { Mood } from '@/lib/hut'

export const BIG = 'h-8 w-full justify-center gap-2 rounded-lg text-[14px]'

export function AuthForm({ title, line, error, fields, busy, button, foot, onSubmit, children }: {
  title: string
  line: string
  error: Error | null
  fields: readonly string[]
  busy: boolean
  button: string
  foot?: ReactNode
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  children: ReactNode
}) {
  return <EntryScreen title={title} line={line} foot={foot}>
    <form className="flex w-full flex-col gap-4 text-left" noValidate onSubmit={(event) => { event.preventDefault(); onSubmit(event) }}>
      <ErrorNote message={formError(error, fields)} />
      {children}
      <Button type="submit" variant="primary" className={BIG} disabled={busy}>{busy ? `${button}…` : button}</Button>
    </form>
  </EntryScreen>
}

export function EntryScreen({ title, line, foot, mood, moving = false, children }: { title: string; line?: ReactNode; foot?: ReactNode; mood?: Mood; moving?: boolean; children?: ReactNode }) {
  return <div className="relative isolate flex h-dvh flex-col items-center justify-center-safe overflow-y-auto bg-canvas p-6 text-center text-ink">
    <title>{`${title} · OpenHut`}</title>
    <div aria-hidden className="fixed inset-0 -z-10 overflow-hidden">
      <div className="absolute -inset-6 blur-[6px] saturate-[.7]"><SampleProduct /></div>
      <div className="absolute inset-0 bg-white/45 dark:bg-black/35" />
    </div>
    <div role="dialog" aria-modal="true" aria-label={title} className="flex w-[360px] max-w-full flex-col items-center overflow-hidden rounded-xl border border-hair bg-card shadow-[0_24px_64px_rgb(0_0_0/.12),0_2px_8px_rgb(0_0_0/.06)] dark:shadow-[0_24px_64px_rgb(0_0_0/.45),0_2px_8px_rgb(0_0_0/.25)]">
      <div className="flex w-full flex-col items-center p-6">
        <span className="relative isolate mb-3 size-10 shrink-0">
          <Hut mood={mood} className={moving ? 'size-full' : 'still size-full'} />
        </span>
        <h1 className="m-0 text-[20px]/[28px] font-semibold tracking-[-.01em] text-balance">{title}</h1>
        {line && <p className="m-0 mt-1 max-w-[320px] text-[14px]/[20px] text-balance text-body">{line}</p>}
        <div className="mt-6 flex w-full flex-col items-center gap-3 text-[13px]/[18px] empty:hidden">{children}</div>
      </div>
      {foot && <div className="flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-hair px-6 py-3 text-[13px]/[18px] text-balance text-mute">{foot}</div>}
    </div>
  </div>
}
