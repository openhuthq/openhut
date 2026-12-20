import { instantMotion } from '@/lib/motion'
import { useEffect, useRef, useState, type RefObject, type TouchEvent } from 'react'
import { flushSync } from 'react-dom'
import { ArrowLeft01Icon, PlusSignIcon, Tick02Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/confirm-button'
import { Hut, HutMark } from '@/components/hut'
import { I } from '@/components/kit'
import { useEdgeSwipe } from '@/lib/edge'
import { ordered, placeOf, returnTo, type Hut as SavedHut } from '@/lib/huts'
import { addHut, forgetHut, hereUrl, inLauncher, LAUNCHER, openHut, savedHuts, savedInstance, shown } from '@/lib/native'
import { reachable } from '@/lib/reach'
import { navigate } from '@/lib/router'
import { cn } from '@/lib/utils'

const SWIPE = 88

export function HutsPage() {
  const here = inLauncher() ? undefined : hereUrl()
  const [huts, setHuts] = useState<SavedHut[]>()
  const [down, setDown] = useState<string[]>([])
  const [back, setBack] = useState<string>()
  const [removing, setRemoving] = useState<SavedHut>()
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => {
    void Promise.all([savedHuts(), savedInstance()]).then(([saved, instance]) => {
      if (!saved.length && !here) return location.replace(`${LAUNCHER}/?scan`)
      setHuts(ordered({ huts: saved, here }))
      setBack(here ?? returnTo({ huts: saved, instance }))
      for (const hut of saved) {
        if (hut.origin !== here) void reachable(hut.origin).then((up) => { if (!up) setDown((was) => [...was, hut.origin]) })
      }
      shown()
    })
  }, [])
  const leave = () => {
    if (here) navigate('/', true)
    else if (back) void openHut(back)
  }
  const open = (hut: SavedHut) => {
    if (hut.origin === here) navigate('/', true)
    else void openHut(hut.origin, hut.name)
  }
  const add = () => {
    if (here) addHut()
    else location.href = back ? `${LAUNCHER}/?scan&add=${encodeURIComponent(back)}` : `${LAUNCHER}/?scan`
  }
  const remove = async (hut: SavedHut) => {
    await forgetHut(hut.origin)
    const left = (huts ?? []).filter((each) => each.origin !== hut.origin)
    if (!left.length) return location.replace(`${LAUNCHER}/?scan`)
    slide(() => setHuts(left))
    if (back === hut.origin) setBack(left[0]?.origin)
  }
  return <div ref={page} className="flex h-dvh flex-col overflow-y-auto bg-sidebar pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-ink">
    <title>Your huts · OpenHut</title>
    {back && <>
      <Button type="button" variant="bare" data-back aria-label="Back" className="fixed top-[calc(env(safe-area-inset-top)+8px)] left-4 z-50 grid size-10 place-items-center rounded-full bg-card p-0 text-ink" onClick={leave}><I icon={ArrowLeft01Icon} size={20} /></Button>
      <EdgeBack page={page} onBack={leave} />
    </>}
    <div className="m-auto flex w-full max-w-[420px] flex-col px-5 py-16">
      <div className="mb-6 flex flex-col items-center gap-2.5">
        <Hut className="size-14" />
        <h1 className="m-0 text-[28px]/[34px] font-semibold tracking-[-.03em]">Your huts</h1>
        {here && new URLSearchParams(location.search).has('already') && <p role="status" className="m-0 text-center text-sm text-body">You’re already signed in. Choose a hut to continue.</p>}
      </div>
      <div className="overflow-hidden rounded-[22px] bg-card shadow-[0_1px_2px_oklch(0%_0_0/.05)]">
        {huts?.map((hut) => <Row key={hut.origin} hut={hut} current={hut.origin === here} down={down.includes(hut.origin)} onOpen={() => open(hut)} onRemove={() => setRemoving(hut)} />)}
      </div>
      <Button type="button" variant="bare" className="mx-auto mt-4 flex h-12 items-center gap-1.5 px-4 text-base text-body" onClick={add}><I icon={PlusSignIcon} size={18} />Add a hut</Button>
    </div>
    <ConfirmDialog open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(undefined) }} question={`Remove ${removing?.name ?? 'this hut'}?`} detail="Only from this phone." action="Remove" onConfirm={() => removing && remove(removing)} />
  </div>
}

type Drag = { x: number; y: number; from: number; moved: boolean }

function slide(change: () => void) {
  if (!document.startViewTransition || instantMotion()) return change()
  document.startViewTransition(() => flushSync(change))
}

function Row({ hut, current, down, onOpen, onRemove }: { hut: SavedHut; current: boolean; down: boolean; onOpen: () => void; onRemove: () => void }) {
  const [shift, setShift] = useState(0)
  const [dragging, setDragging] = useState(false)
  const row = useRef<HTMLButtonElement>(null)
  const drag = useRef<Drag>(null)
  const start = (event: TouchEvent) => {
    const touch = event.touches[0]
    drag.current = touch ? { x: touch.clientX, y: touch.clientY, from: shift, moved: false } : null
  }
  const move = (event: TouchEvent) => {
    const touch = event.touches[0]
    const at = drag.current
    if (current || !touch || !at) return
    const dx = touch.clientX - at.x
    if (!at.moved && Math.abs(dx) < Math.abs(touch.clientY - at.y) + 6) return
    at.moved = true
    setDragging(true)
    setShift(Math.min(0, Math.max(-SWIPE, at.from + dx)))
  }
  const end = () => {
    setDragging(false)
    if (drag.current?.moved) setShift((was) => was < -SWIPE / 2 ? -SWIPE : 0)
  }
  const removeAfterSwipe = () => {
    // The swipe action hides on close. Give the dialog a stable focus target.
    drag.current = null
    row.current?.focus({ preventScroll: true })
    setShift(0)
    onRemove()
  }
  const tap = () => {
    if (drag.current?.moved) return
    if (shift) return setShift(0)
    onOpen()
  }
  return <div className="relative overflow-hidden border-hair not-first:border-t" style={{ viewTransitionName: `hut-${hut.origin.replace(/[^a-z0-9]/gi, '-')}` }}>
    {!current && <Button type="button" variant="bare" aria-hidden={!shift} tabIndex={shift ? 0 : -1} className="absolute inset-y-0 right-0 flex w-[88px] items-center justify-center rounded-none bg-destructive p-0 text-[15px] font-semibold text-white" onClick={removeAfterSwipe}>Remove</Button>}
    <div className={cn('relative flex h-16 items-center gap-3 bg-card pr-4', !dragging && 'transition-[translate] duration-200')} style={{ translate: `${shift}px 0` }} onTouchStart={start} onTouchMove={move} onTouchEnd={end}>
      <Button ref={row} type="button" variant="bare" className="flex h-auto min-w-0 flex-1 items-center justify-start gap-3 self-stretch rounded-none p-0 pl-4 text-left font-normal focus-visible:inset-ring-2 focus-visible:inset-ring-ink" onClick={tap}>
        <span className={cn('grid size-[34px] shrink-0 place-items-center rounded-[10px] bg-hover', down && 'opacity-60')}>
          {down ? <Hut mood="asleep" className="size-[22px]" /> : <HutMark website={hut.website} className="size-[22px]" />}
        </span>
        <span className="grid min-w-0 leading-tight">
          <span className="truncate text-[17px] font-medium">{hut.name}</span>
          <span className="truncate text-[13.5px] text-mute">{down ? `Can’t reach · ${placeOf(hut.origin)}` : placeOf(hut.origin)}</span>
        </span>
      </Button>
      {current && <I icon={Tick02Icon} size={20} className="shrink-0 text-ink" />}
      {down && !current && !shift && <Button type="button" variant="bare" className="h-11 shrink-0 px-1 text-[15px] font-medium text-destructive" onClick={onRemove}>Remove</Button>}
    </div>
  </div>
}

function EdgeBack({ page, onBack }: { page: RefObject<HTMLElement | null>; onBack: () => void }) {
  useEdgeSwipe({ page, onBack })
  return null
}
