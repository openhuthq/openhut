import type { CSSProperties } from 'react'

type Symbol = 'plus' | 'cancel' | 'mic' | 'stop' | 'arrow' | 'spinner'

// Keep the shape and weight consistent in the phone web view and mobile browsers.
export function PhoneComposerIcon({ name }: { name: Symbol }) {
  if (name === 'spinner') return <span aria-hidden data-moves-inside className="relative block size-5 text-mute">
    {Array.from({ length: 8 }, (_, i) => <i key={i} className="absolute top-0 left-[9px] h-[6px] w-0.5 origin-[1px_10px] mic-spoke rounded-full bg-current"
      style={{ '--i': i } as CSSProperties} />)}
  </span>
  return <svg aria-hidden className={name === 'stop' ? 'size-3.5' : name === 'arrow' ? 'size-4' : 'size-5'} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={name === 'arrow' ? 2.4 : 1.8} strokeLinecap="round" strokeLinejoin="round">
    {name === 'plus' && <path d="M2 10h16M10 2v16" />}
    {name === 'cancel' && <path d="m4 4 12 12M16 4 4 16" />}
    {name === 'mic' && <><rect x="6.7" y="1" width="6.6" height="11.2" rx="3.3" strokeWidth="1.6" /><path strokeWidth="1.6" d="M3.6 9a6.4 6.4 0 0 0 12.8 0M10 15.4V19M6.8 19h6.4" /></>}
    {name === 'stop' && <rect x="2" y="2" width="16" height="16" rx="3" fill="currentColor" stroke="none" />}
    {name === 'arrow' && <path d="M10 18V2m-7 7 7-7 7 7" />}
  </svg>
}
