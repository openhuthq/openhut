import type { FormEvent, ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/error-note'
import { Hut } from '@/components/hut'
import { formError } from '@/lib/api-client'
import type { Mood } from '@/lib/hut'

export const BIG = 'h-11 w-full justify-center gap-2 rounded-[10px] text-[15px]'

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

export function EntryScreen({ title, line, foot, mood, moving = false, backdrop, children }: { title: string; line?: ReactNode; foot?: ReactNode; mood?: Mood; moving?: boolean; backdrop?: ReactNode; children?: ReactNode }) {
  if (backdrop) return <div className="relative isolate flex h-dvh flex-col items-center justify-center-safe overflow-y-auto bg-canvas p-6 text-center text-ink">
    <title>{`${title} · OpenHut`}</title>
    <div aria-hidden className="fixed inset-0 -z-10 overflow-hidden">
      <div className="absolute -inset-6 blur-[6px] saturate-[.7]">{backdrop}</div>
      <div className="absolute inset-0 bg-white/45 dark:bg-black/35" />
    </div>
    <div role="dialog" aria-modal="true" aria-label={title} className="flex w-[380px] max-w-full flex-col items-center overflow-hidden rounded-2xl border border-hair bg-card shadow-[0_24px_64px_rgb(0_0_0/.12),0_2px_8px_rgb(0_0_0/.06)] dark:shadow-[0_24px_64px_rgb(0_0_0/.45),0_2px_8px_rgb(0_0_0/.25)]">
      <div className="flex w-full flex-col items-center px-7 pt-8 pb-7">
        <span className="relative isolate mb-[18px] size-14 shrink-0">
          <Hut mood={mood} className={moving ? 'size-full' : 'still size-full'} />
        </span>
        <h1 className="m-0 text-[22px]/[28px] font-bold tracking-[-.02em] text-balance">{title}</h1>
        {line && <p className="m-0 mt-2 max-w-[320px] text-[14px]/[20px] text-balance text-body">{line}</p>}
        <div className="mt-6 flex w-full flex-col items-center gap-3 text-[13px]/[18px] empty:hidden">{children}</div>
      </div>
      {foot && <div className="flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-hair px-7 pt-3.5 pb-4 text-[12.5px]/[18px] text-balance text-mute">{foot}</div>}
    </div>
  </div>
  return <div className="flex h-dvh flex-col bg-canvas pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-center text-ink">
    <title>{`${title} · OpenHut`}</title>
    <div className="h-[52px] shrink-0" />
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center-safe overflow-y-auto px-6 py-6">
      <div className="flex w-[360px] max-w-full flex-col items-center">
        <span className="relative isolate mb-7 size-[88px] shrink-0 phone:size-20">
          <Hut mood={mood} className={moving ? 'size-full' : 'still size-full'} />
        </span>
        <h1 className="m-0 text-[30px]/[36px] font-bold tracking-[-.03em] text-balance phone:text-[28px]/[34px]">{title}</h1>
        {line && <p className="m-0 mt-2 max-w-[320px] text-[15px]/[22px] text-balance text-body">{line}</p>}
        <div className="mt-8 flex w-full flex-col items-center gap-3 text-[13px]/[18px] empty:hidden">{children}</div>
      </div>
    </div>
    {foot && <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-[22px] gap-y-1 px-6 pt-[18px] pb-7 text-[13px] text-mute">{foot}</div>}
  </div>
}
