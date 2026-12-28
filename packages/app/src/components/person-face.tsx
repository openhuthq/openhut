import { useState } from 'react'
import { initialsOf } from '@/lib/format'
import { usePeople } from '@/db/people'
import { cn } from '@/lib/utils'

const HUES = ['--hue-amber', '--hue-blue', '--hue-green', '--hue-red', '--hue-sky', '--hue-teal', '--hue-violet']

function hueOf(email: string): string {
  let hash = 0
  for (const char of email.toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return HUES[hash % HUES.length] ?? '--hue-slate'
}

export function PersonFace({ name, email, size = 36, className, title = name }: { name: string; email: string; size?: number; className?: string; title?: string }) {
  const picture = usePeople().data?.find((person) => person.email === email.toLowerCase())?.picture
  const [broken, setBroken] = useState<string>()
  const hue = `var(${hueOf(email)})`
  return <span role="img" aria-label={name} title={title || undefined} className={cn('grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold select-none', className)}
    style={{ width: size, height: size, fontSize: Math.round(size * (size < 24 ? 0.6 : 0.4)), color: `color-mix(in oklch, ${hue} 55%, var(--ink))`, background: `color-mix(in oklch, ${hue} 18%, transparent)` }}>
    {picture && picture !== broken ? <img src={picture} alt="" referrerPolicy="no-referrer" className="size-full object-cover" onError={() => setBroken(picture)} /> : initialsOf({ name, count: size < 24 ? 1 : 2 })}
  </span>
}
