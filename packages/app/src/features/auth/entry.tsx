import { useEffect, useRef, type FormEvent, type ReactNode } from 'react'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import type { AvatarState } from '@openhut/common/brand/avatars.js'
import { lookOf } from '@/components/agent-face'
import { Creature } from '@/components/creature'
import { PhoneNav } from '@/components/phone-nav'
import { useEdgeSwipe } from '@/lib/edge'
import { lookFor } from '@/lib/face'
import { PHONE, slide, useMedia } from '@/lib/media'
import { isPhone, shown } from '@/lib/native'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/error-note'
import { Hut } from '@/components/hut'
import { Room } from '@/components/room'
import { SampleProduct } from '@/components/sample-product'
import { formError } from '@/lib/api-client'
import type { Mood } from '@/lib/hut'

export const BIG = 'h-10 w-full justify-center gap-2 rounded-lg text-sm native:h-[52px] native:rounded-[14px] native:text-base'

type EntryBack = { label: string; onClick: () => void }

export function AuthForm({ title, line, mood, error, fields, busy, button, foot, back, onSubmit, children }: {
  title: string
  mood?: Mood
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
  return <EntryScreen title={title} line={line} mood={mood} foot={foot} back={back}>
    <form className="flex w-full flex-col gap-4 text-left phone:gap-3" noValidate onSubmit={(event) => { event.preventDefault(); onSubmit(event) }}>
      <ErrorNote message={formError(error, fields)} />
      {children}
      <Button type="submit" className={BIG} disabled={busy}>{busy ? `${button}…` : button}</Button>
    </form>
  </EntryScreen>
}

// Native reports --kb. Web keyboards can shrink just the visual viewport.
export function useEntryViewport<T extends HTMLElement>() {
  const screen = useRef<T>(null)
  useEffect(() => {
    const viewport = window.visualViewport
    const node = screen.current
    if (!viewport || !node || isPhone()) return
    const resize = () => {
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

type Panel = { mood: AvatarState; face?: string }

export function EntryScreen({ title, panel, line, foot, back, close, icon, mood, moving = false, children }: { title: string; panel?: Panel; line?: ReactNode; foot?: ReactNode; back?: EntryBack; close?: () => void; icon?: ReactNode; mood?: Mood; moving?: boolean; children?: ReactNode }) {
  const screen = useEntryViewport<HTMLDivElement>()
  const phone = useMedia(PHONE)
  const wide = useMedia('(min-width: 900px)')
  const split = wide && !phone && !isPhone() && panel
  const stack = !split && panel
  const exit = back?.onClick ?? close
  const footer = back && !phone
    ? <Button type="button" variant="link" className="h-auto text-[13px] font-normal text-mute" onClick={back.onClick}>{back.label}</Button>
    : foot
  const none = useRef<HTMLDivElement>(null)
  useEdgeSwipe({ page: phone && back ? screen : none, onBack: () => {
    // Cloud can reuse the same screen for the previous step.
    if (screen.current) slide({ element: screen.current, to: '0 0' })
    back?.onClick()
  } })
  useEffect(shown, [])
  return <div ref={screen} className={cn('relative isolate flex h-dvh flex-col items-center justify-center-safe overflow-y-auto bg-canvas p-6 text-ink phone:h-[calc(100dvh-var(--kb))] phone:justify-start phone:overflow-hidden phone:pt-[env(safe-area-inset-top)] phone:pr-[env(safe-area-inset-right)] phone:pb-[var(--safe-bottom)] phone:pl-[env(safe-area-inset-left)]', split && 'justify-start bg-card pt-[max(96px,24dvh)] pr-[calc(50%+32px)] pb-12 pl-8', stack && 'justify-start bg-card p-0 phone:bg-card phone:pt-0')}>
    <title>{`${title} · OpenHut`}</title>
    {split ? <>
      <div className="absolute top-8 left-10 flex items-center gap-2 text-[19px] font-semibold tracking-[-.04em]"><Hut className="size-8" />OpenHut</div>
      <EntryPanel {...split} />
    </> : stack ? <EntryPanel {...stack} stack /> : !phone && <div aria-hidden className="fixed inset-0 -z-10 overflow-hidden">
      <div className="absolute -inset-6 blur-[6px] saturate-[.7]"><SampleProduct /></div>
      <div className="absolute inset-0 bg-white/45 dark:bg-black/35" />
    </div>}
    <main aria-label={title} className={cn(
      'flex shrink-0 flex-col gap-3 text-left wrap-anywhere',
      phone ? cn('min-h-0 w-full flex-1 bg-canvas', panel && 'bg-card') : [
        panel ? 'w-[360px] max-w-full gap-6 pb-8' : [
          'w-[420px] max-w-full gap-6 rounded-xl border border-hair bg-card p-8',
          'shadow-[0_24px_64px_rgb(0_0_0/.12),0_2px_8px_rgb(0_0_0/.06)] dark:shadow-[0_24px_64px_rgb(0_0_0/.45),0_2px_8px_rgb(0_0_0/.25)]',
        ],
        panel ? '[&_:focus-visible:not(input)]:ring-2 [&_:focus-visible:not(input)]:ring-action [&_input:focus-visible]:border-mute-2' : '[&_:focus-visible:not([type=radio])]:ring-2 [&_:focus-visible]:ring-action',
      ],
    )}>
      {phone && exit && <div className={cn('px-4 pt-2', stack && 'absolute top-[env(safe-area-inset-top)] left-[env(safe-area-inset-left)] z-10')}><PhoneNav back={!!back} label={back?.label} onClick={exit} /></div>}
      <div className={cn('flex flex-col gap-1.5 phone:items-center phone:px-6 phone:text-center', split && icon && 'items-start', stack ? 'items-center pt-6 text-center' : exit ? 'phone:pt-[4dvh]' : 'phone:pt-[calc(4dvh+56px)]')}>
        {icon ?? (!panel && <span className="relative isolate mb-3 size-10 shrink-0 phone:mb-5 phone:size-24">
          <Hut mood={mood} className={moving ? 'size-full' : 'still size-full'} />
        </span>)}
        <h1 className="m-0 text-[24px]/[32px] font-semibold tracking-[-.015em] text-balance">{title}</h1>
        {line && <p className="m-0 text-sm text-mute phone:max-w-[320px] phone:text-base phone:text-balance">{line}</p>}
      </div>
      <div key={title} className="motion-safe:phone:animate-[pushin_.42s_var(--ease-spring)] flex flex-col gap-4 text-sm empty:hidden phone:mx-auto phone:min-h-0 phone:w-full phone:max-w-[460px] phone:overflow-y-auto phone:px-6 phone:pt-4 phone:pb-5 phone:[&_input:not([type=checkbox],[type=radio])]:min-h-11 phone:[&>*]:shrink-0">
        {children && <div className={cn('flex w-full flex-col gap-3 empty:hidden', panel && '[&>form]:gap-4')}>{children}</div>}
        {footer && <div className="text-[13px]/[18px] text-mute phone:text-center">{footer}</div>}
      </div>
    </main>
  </div>
}

const CREW = [
  { head: 'sagu', place: 'bottom-[31%] left-[12%] w-[34%]' },
  { head: 'pogo', place: 'bottom-[31%] left-[54%] w-[34%] delay-75' },
  { head: 'bloop', place: '-bottom-[3%] left-0 w-[34%] delay-150' },
  { head: 'tutti', place: '-bottom-[5%] left-[65%] w-[35%] delay-200' },
]

function EntryPanel({ mood, face = EGGHEAD.face, stack = false }: Panel & { stack?: boolean }) {
  return <aside aria-hidden className={cn('pointer-events-none @container-size overflow-hidden bg-sidebar select-none', stack ? 'relative h-[40%] w-full shrink-0' : 'fixed inset-y-0 right-0 w-1/2 border-l border-hair')}>
    <Room asleep={mood === 'sleep'} className={cn('absolute', stack ? 'bottom-0 left-1/2 h-auto w-[max(110cqh,48cqw)] -translate-x-1/2 overflow-visible' : 'inset-0')} />
    <div className={cn('absolute inset-x-0 bottom-0 mx-auto aspect-4/3', stack ? 'w-[min(75cqw,80cqh)]' : 'w-[min(75cqw,100cqh)]')}>
      {CREW.map(({ head, place }, index) => <Pop key={head} place={place}>
        <Creature look={lookFor(head, head)} state={mood === 'thinking' && index % 2 ? 'waiting' : mood} />
      </Pop>)}
      <Pop place="-bottom-[5%] left-[28%] w-[44%] delay-300"><Creature look={lookOf({ ...EGGHEAD, face })} state={mood === 'thinking' ? 'idle' : mood} /></Pop>
    </div>
  </aside>
}

function Pop({ place, children }: { place: string; children: ReactNode }) {
  return <div className={cn('absolute aspect-square motion-safe:transition-[translate] motion-safe:duration-700 motion-safe:ease-[var(--ease-spring)] motion-safe:starting:translate-y-[160%]', place)}>{children}</div>
}
