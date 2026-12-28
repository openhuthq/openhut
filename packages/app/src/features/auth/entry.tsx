import { useEffect, useRef, type FormEvent, type ReactNode } from 'react'
import { PhoneNav } from '@/components/phone-nav'
import { PHONE, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/error-note'
import { Mark } from '@/components/mark'
import { LaunchChat } from '@/features/auth/launch-chat'
import { formError } from '@/lib/api-client'

type EntryBack = { label: string; onClick: () => void }

export function AuthForm({ title, line, error, fields, busy, button, foot, back, onSubmit, children }: {
  title: string
  line: string
  error: Error | null
  fields: readonly string[]
  busy: boolean
  button: string
  back?: EntryBack
  foot?: ReactNode
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  children: ReactNode
}) {
  return <EntryScreen title={title} line={line} foot={foot} back={back}>
    <form className="flex w-full flex-col gap-4 text-left" noValidate onSubmit={(event) => { event.preventDefault(); onSubmit(event) }}>
      <ErrorNote message={formError(error, fields)} />
      {children}
      <Button size="entry" type="submit" disabled={busy}>{busy ? `${button}…` : button}</Button>
    </form>
  </EntryScreen>
}

// Phone keyboards can shrink just the visual viewport.
function useEntryViewport<T extends HTMLElement>() {
  const screen = useRef<T>(null)
  useEffect(() => {
    const viewport = window.visualViewport
    const node = screen.current
    if (!viewport || !node) return
    const resize = () => {
      if (viewport.scale !== 1) return node.style.removeProperty('height')
      node.style.height = `${viewport.height}px`
      const field = document.activeElement
      if (field instanceof HTMLInputElement && node.contains(field)) field.scrollIntoView({ block: 'nearest' })
    }
    resize()
    viewport.addEventListener('resize', resize)
    return () => viewport.removeEventListener('resize', resize)
  }, [])
  return screen
}

export function EntryScreen({ title, line, foot, back, close, icon, side, centered = false, children }: {
  title: string
  line?: ReactNode
  foot?: ReactNode
  back?: EntryBack
  close?: () => void
  icon?: ReactNode
  side?: (wide: boolean) => ReactNode
  centered?: boolean
  children?: ReactNode
}) {
  const screen = useEntryViewport<HTMLDivElement>()
  const phone = useMedia(PHONE)
  const wide = useMedia('(min-width: 900px)') && !phone
  const exit = back?.onClick ?? close
  const art = centered ? undefined : side?.(wide) ?? <LaunchChat wide={wide} />
  const split = wide && !!art
  const leave = back && !phone && <Button variant="quiet" size="text" onClick={back.onClick}>{back.label}</Button>
  return <div ref={screen} className="flex h-dvh bg-card text-ink [&_a:focus-visible]:underline [&_button:focus-visible]:underline [&_input:focus-visible]:border-mute phone:@container-size phone:pt-[env(safe-area-inset-top)] phone:pr-[env(safe-area-inset-right)] phone:pb-[var(--safe-bottom)] phone:pl-[env(safe-area-inset-left)]">
    <title>{`${title} · OpenHut`}</title>
    <main aria-label={title} className={cn('flex min-w-0 flex-1 flex-col', split && 'max-w-[560px] border-r border-hair')}>
      <div className="flex h-24 shrink-0 items-center px-10 phone:h-14 phone:px-4">
        {phone && exit
          ? <PhoneNav back={!!back} label={back?.label} onClick={exit} className="self-center" />
          : <span className="flex items-center gap-2 text-base font-semibold phone:px-2"><Mark className="size-[22px]" />openhut</span>}
      </div>
      <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-8 pb-10 phone:px-6 phone:pb-6">
        {art && !wide && <div className="w-full shrink-0 pt-4 pb-8 [@container(height<560px)]:hidden">{art}</div>}
        <div key={title} data-moves className={cn('flex w-[360px] max-w-full shrink-0 animate-arrive flex-col gap-6 text-left wrap-anywhere phone:w-full phone:max-w-[420px]', wide && !centered && 'mt-[12dvh]', centered && 'my-auto phone:mt-[8dvh]')}>
          <div className={cn('flex flex-col gap-1', centered && 'items-center text-center')}>
            {icon}
            <h1 className="m-0 text-[24px]/[32px] font-semibold text-balance">{title}</h1>
            {line && <p className="m-0 text-base text-mute text-pretty">{line}</p>}
          </div>
          {children && <div className="flex w-full flex-col gap-4 text-sm empty:hidden [&_input:not([type=checkbox],[type=radio])]:h-10 phone:[&_input:not([type=checkbox],[type=radio])]:h-12 [&_input:not([type=checkbox],[type=radio])]:text-base">{children}</div>}
          {(foot || leave) && <div className={cn('flex flex-wrap items-center gap-x-6 gap-y-2 text-caption text-pretty text-mute', centered && 'justify-center text-center')}>{foot}{leave}</div>}
        </div>
      </div>
    </main>
    {split && <aside className="flex min-w-0 flex-1 items-center justify-center overflow-hidden p-10 select-none">{art}</aside>}
  </div>
}
