import { useEffect, useRef, useState } from 'react'
import { Cancel01Icon, ArrowExpand01Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Button, Press } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { ACTION_WORDS, addressOf } from '@/features/computer/computer'
import { useLive } from '@/features/computer/live'
import { Screen } from '@/features/computer/screen'
import { PHONE, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'

export function BrowserFloat({ bot, forced, onClearForced, onBrowsing, onDock }: { bot: Bot; forced: boolean; onClearForced: () => void; onBrowsing: (browsing: boolean) => void; onDock: () => void }) {
  const live = useLive(bot.id, { open: false })
  const phone = useMedia(PHONE)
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
  if (phone) return <aside aria-label={`${bot.name}’s floating browser`} className="fixed top-[calc(env(safe-area-inset-top)+56px)] right-3 z-30 w-[156px] overflow-hidden rounded-xl border border-hair bg-[#0b0d10] shadow-sheet">
    <Press aria-label={`Open ${bot.name}’s browser`} onClick={onDock} className="block aspect-[16/10] w-full p-0">
      <Screen url={live.liveUrl} control={false} thumbnail label={`${bot.name}’s browser preview`} />
    </Press>
    <span className="absolute top-1.5 right-1.5 rounded-full border border-hair bg-card/85 backdrop-blur-md">
      <Button variant="ghost" size="icon-xs" aria-label="Dismiss floating browser" onClick={dismiss}>
        <I icon={Cancel01Icon} size={12} />
      </Button>
    </span>
  </aside>
  return <aside aria-label={`${bot.name}’s floating browser`} data-float className="group/float absolute right-[calc(16px-var(--float-room,0px))] bottom-3 z-30 w-[320px] overflow-hidden rounded-xl border border-hair bg-[#0b0d10] shadow-dialog">
    <Press aria-label={`Open ${bot.name}’s browser full screen`} onClick={onDock} className="block aspect-[16/10] w-full p-0">
      <Screen url={live.liveUrl} control={false} thumbnail label={`${bot.name}’s browser preview`} />
    </Press>
    <div className="absolute top-2 right-2 flex items-center gap-0.5 rounded-lg border border-hair bg-card/90 p-0.5 opacity-0 shadow-sm backdrop-blur-md transition-opacity group-hover/float:opacity-100 group-focus-within/float:opacity-100 pointer-coarse:opacity-100">
      <Button variant="ghost" size="icon-xs" aria-label="Open full screen" title="Open full screen" onClick={onDock}><I icon={ArrowExpand01Icon} size={14} /></Button>
      <Button variant="ghost" size="icon-xs" aria-label="Dismiss floating browser" title="Dismiss" onClick={dismiss}><I icon={Cancel01Icon} size={13} /></Button>
    </div>
    <div className="flex items-center gap-2 border-t border-hair bg-card/95 px-2.5 py-1.5 text-xs text-body">
      <i aria-hidden className={cn('size-[6px] shrink-0 rounded-full', live.busy ? 'animate-blink bg-fail' : 'bg-mute-2')} />
      <span className="min-w-0 flex-1 truncate">{doing}</span>
    </div>
  </aside>
}
