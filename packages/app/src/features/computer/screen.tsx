import { withBase } from '@/lib/base'
import { cn } from '@/lib/utils'

export function Screen({ url, control, thumbnail, label, className, onInput }: { url?: string; control: boolean; thumbnail?: boolean; label: string; className?: string; onInput?: () => void }) {
  if (!url) return null
  const src = url.startsWith('/') ? withBase(url) : url
  return <div className={cn('relative size-full', className)} onPointerDownCapture={() => control && onInput?.()} onKeyDownCapture={() => control && onInput?.()}>
    <iframe title={label} src={src} allow="autoplay; clipboard-read; clipboard-write" className={cn('block border-0 bg-[#0b0d10]', thumbnail ? 'size-[400%] max-w-none origin-top-left scale-25' : 'size-full', !control && 'pointer-events-none')} />
  </div>
}
