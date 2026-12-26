import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { ArrowExpand01Icon, Cancel01Icon, PanelRightIcon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Button, Press } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { ACTION_WORDS, addressOf } from '@/features/computer/computer'
import { useLive } from '@/features/computer/live'
import { Screen } from '@/features/computer/screen'
import { floatSpot, type Spot } from '@/features/computer/float-spot'
import { PHONE, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'

const TAP_PX = 6
const TOP = 10_000

let lastSpot: Spot | undefined

function useDrag(initial: Spot) {
  const [spot, setSpot] = useState(lastSpot ?? initial)
  const press = useRef<{ id: number; x: number; y: number; spot: Spot; space: { width: number; height: number } }>(undefined)
  const dragged = useRef(false)
  const end = (event: PointerEvent<HTMLElement>) => {
    if (press.current?.id === event.pointerId) press.current = undefined
  }
  return { spot, dragged, handlers: {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      dragged.current = false
      if (event.button || press.current || (event.target as Element).closest('[data-float-actions]')) return
      const card = event.currentTarget.getBoundingClientRect()
      const area = event.currentTarget.offsetParent!.getBoundingClientRect()
      press.current = { id: event.pointerId, x: event.clientX, y: event.clientY, spot: { right: area.right - card.right, bottom: area.bottom - card.bottom }, space: { width: area.width - card.width, height: area.height - card.height } }
      event.currentTarget.setPointerCapture(event.pointerId)
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const start = press.current
      if (start?.id !== event.pointerId) return
      const by = { x: event.clientX - start.x, y: event.clientY - start.y }
      if (!dragged.current && Math.hypot(by.x, by.y) < TAP_PX) return
      dragged.current = true
      lastSpot = floatSpot({ from: start.spot, by, space: start.space })
      setSpot(lastSpot)
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
  } }
}

export function BrowserFloat({ bot, forced, onClearForced, onBrowsing, onDock, onFull }: { bot: Bot; forced: boolean; onClearForced: () => void; onBrowsing: (browsing: boolean) => void; onDock: () => void; onFull: () => void }) {
  const live = useLive(bot.id, { open: false })
  const phone = useMedia(PHONE)
  const { spot, dragged, handlers } = useDrag({ right: 0, bottom: phone ? TOP : 0 })
  const [dismissedUrl, setDismissedUrl] = useState<string>()
  const hadLive = useRef(false)
  useEffect(() => onBrowsing(live.busy), [live.busy, onBrowsing])
  useEffect(() => () => onBrowsing(false), [onBrowsing])
  useEffect(() => {
    if (live.liveUrl) {
      hadLive.current = true
      return
    }
    if (!hadLive.current) return
    hadLive.current = false
    setDismissedUrl(undefined)
    onClearForced()
  }, [live.liveUrl, onClearForced])
  const visible = !!live.liveUrl && (forced || live.busy) && dismissedUrl !== live.liveUrl
  if (!visible) return null
  const dismiss = () => {
    setDismissedUrl(live.liveUrl)
    onClearForced()
  }
  const host = addressOf(live.url).host.replace(/^www\./, '')
  const last = live.actions[0]
  const doing = last ? ACTION_WORDS[last.action] ?? last.action : host || `${bot.name}’s browser`
  return <div className="pointer-events-none absolute inset-x-4 inset-y-3 z-30 phone:inset-x-3">
    <aside aria-label={`${bot.name}’s floating browser`} {...handlers} onClick={(event) => { if (!event.detail || !dragged.current) onDock() }}
      style={{ '--sx': `${spot.right}px`, '--sy': `${spot.bottom}px` } as CSSProperties}
      className="group/float pointer-events-auto absolute right-[max(0px,min(var(--sx),100%_-_320px))] bottom-[max(0px,min(var(--sy),100%_-_232px))] w-[320px] cursor-grab touch-none overflow-hidden rounded-xl border border-hair bg-[#0b0d10] shadow-dialog select-none active:cursor-grabbing phone:right-[max(0px,min(var(--sx),100%_-_156px))] phone:bottom-[max(0px,min(var(--sy),100%_-_100px))] phone:w-[156px]">
      <Press aria-label={`Open ${bot.name}’s browser beside the chat`} className="block aspect-[16/10] w-full cursor-[inherit] p-0">
        <Screen url={live.liveUrl} control={false} thumbnail label={`${bot.name}’s browser preview`} />
      </Press>
      <div data-float-actions onClick={(event) => event.stopPropagation()} className="absolute top-2 right-2 flex cursor-default items-center gap-0.5 rounded-lg border border-hair bg-card/90 p-0.5 opacity-0 shadow-sm backdrop-blur-md transition-opacity group-hover/float:opacity-100 group-focus-within/float:opacity-100 pointer-coarse:opacity-100">
        {!phone && <Button variant="ghost" size="icon-xs" aria-label="Open beside the chat" title="Open beside the chat" onClick={onDock}><I icon={PanelRightIcon} size={14} /></Button>}
        {!phone && <Button variant="ghost" size="icon-xs" aria-label="Open full screen" title="Open full screen" onClick={onFull}><I icon={ArrowExpand01Icon} size={14} /></Button>}
        <Button variant="ghost" size="icon-xs" aria-label="Dismiss floating browser" title="Dismiss" onClick={dismiss}><I icon={Cancel01Icon} size={13} /></Button>
      </div>
      {!phone && <div className="flex items-center gap-2 border-t border-hair bg-card/95 px-2.5 py-1.5 text-xs text-body">
        <i aria-hidden className={cn('size-[6px] shrink-0 rounded-full', live.busy ? 'animate-blink bg-fail' : 'bg-mute-2')} />
        <span className="min-w-0 flex-1 truncate">{doing}</span>
      </div>}
    </aside>
  </div>
}
