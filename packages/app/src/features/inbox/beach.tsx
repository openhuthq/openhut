import { useEffect, useState } from 'react'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Face } from '@/components/agent-face'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type Player = Pick<Agent, 'id' | 'name' | 'instructions' | 'face'>
const GUESTS: Player[] = ['beach-one', 'beach-two'].map((id) => ({ id, name: '', instructions: '', face: null }))
const SPOTS = ['left-[21.9%]', 'left-[63.75%]'] as const

export function Beach({ agents, playing }: { agents: Player[]; playing: boolean }) {
  const crew = agents.length > 1 ? agents : [...agents, ...GUESTS].slice(0, 2)
  const [picked, setPicked] = useState<[number, number]>([0, 1])
  const [touched, setTouched] = useState(false)
  useEffect(() => {
    const stop = () => setTouched(true)
    addEventListener('touchstart', stop, { capture: true, once: true, passive: true })
    return () => removeEventListener('touchstart', stop, { capture: true })
  }, [])
  const swap = (spot: number) => setPicked((now) => {
    const next: [number, number] = [...now]
    do next[spot] = (next[spot] + 1) % crew.length
    while (next[0] % crew.length === next[1] % crew.length)
    return next
  })
  const moving = playing && !touched
  return <div data-moves-inside={moving || undefined} className={cn('beach relative w-[min(600px,94%)]', moving && 'beach-playing')}>
    <svg viewBox='0 0 640 340' className='block h-auto w-full' aria-hidden fill='#fbe3c8' strokeLinecap='round' strokeLinejoin='round'>
      <g>
          <path d='M37 308q0-12 36-15c47 0 108 2 157 1 23 0 31-22 57-28 21-6 44-7 65-1 24 6 35 29 58 29 48 2 104-2 156-1 24 2 40 6 39 14-1 10-35 15-83 17-92 5-144 1-205 3-76 2-165 3-227-3-32-3-53-8-53-16Z' fill='#f1d4a0' stroke='#0b0b0b' strokeWidth='5'/>
          <g fill='#c9952a'>
            <ellipse cx='106' cy='308' rx='4' ry='1.8'/><circle cx='115' cy='305' r='1.6'/>
            <ellipse cx='259' cy='294' rx='3.3' ry='1.6'/><circle cx='266' cy='291' r='1.5'/>
            <ellipse cx='361' cy='312' rx='4' ry='1.8'/><circle cx='370' cy='309' r='1.6'/>
            <ellipse cx='516' cy='304' rx='3.5' ry='1.7'/>
          </g>
        </g>
        <g transform='translate(-12 0)' stroke='#0b0b0b' strokeWidth='4.8'>
          <g>
            <path d='M72 294c12-25 16-53 18-79l9 1c1 31-4 61-10 80-1 5-19 4-17-2Z' fill='#c9952a'/>
            <path d='M88.5 239q4 3 8.3 2l-.7 5q-5 1-8.3-2Zm-4.4 25q4.7 3.5 9.1 2.4l-.9 4.8q-5 .6-9.4-2.7Z' fill='#f7c948' stroke='none'/>
          </g>
          <g className='beach-palm' fill='#78bb77'>
            <path d='M94 214c-16-2-29-16-30-31 13 0 29 9 32 22 5-17 17-26 30-24-2 17-12 31-29 36Z'/>
            <path d='M94 214c-10-17-35-20-52-5-3 3-1 5 3 5 7-1 13-1 19 1l2-4 2 5q14 6 26-2Z'/>
            <path d='M95 214c12-17 36-13 50 2 3 4 1 6-4 5l-13-2-4-5-1 5q-15 2-28-5Z'/>
            <path d='M94 214c-17-3-34 11-35 30 0 4 3 4 6 1l11-8 1-6 3 3q13-7 14-20Z'/>
            <path d='M95 214c17-3 34 9 35 27 1 5-2 6-6 3l-11-7-2-6-2 3q-12-5-14-20Z'/>
          </g>
          <g fill='#c9952a' strokeWidth='3.4'>
            <circle cx='89' cy='216' r='5.6'/><circle cx='97' cy='219' r='5'/>
          </g>
        </g>
        <g transform='translate(250.5 140) scale(1.25)'>
          <g>
            <rect x='27' y='53' width='54' height='45' rx='10' fill='#fbe3c8' stroke='#0b0b0b' strokeWidth='5.5'/>
            <path d='M54 20 92 56q3 6-4 6H20q-7 0-4-6z' fill='#f7c948' stroke='#0b0b0b' strokeWidth='5.5'/>
            <path d='M37 41q4.5 4 9 0t9 0 9 0 9 0M25 52q4.8 4 9.7 0t9.7 0 9.7 0 9.7 0 9.7 0 9.7 0' fill='#f7c948' stroke='#c9952a' strokeWidth='2.8'/>
          </g>
          <g>
            <ellipse cx='37' cy='83' rx='4.3' ry='2.7' fill='#f5a48c'/>
            <ellipse cx='71' cy='83' rx='4.3' ry='2.7' fill='#f5a48c'/>
            <g className='beach-eyes' fill='#0b0b0b'>
              <ellipse cx='44' cy='76' rx='5.2' ry='6.2'/><ellipse cx='64' cy='76' rx='5.2' ry='6.2'/>
              <circle cx='46' cy='73.5' r='2.1' fill='#fff'/><circle cx='66' cy='73.5' r='2.1' fill='#fff'/>
            </g>
            <g>
              <path d='M49.5 85q4.5 4 9 0' fill='#fbe3c8' stroke='#0b0b0b' strokeWidth='3'/>
            </g>
          </g>
          <g stroke='#0b0b0b'>
            <rect x='52.5' y='8.5' width='3' height='12' rx='1.5' fill='#fbe3c8' strokeWidth='1.6'/>
            <path d='M55.5 9 69 13.5 55.5 18Z' fill='#ff5a3c' strokeWidth='3'/>
          </g>
        </g>
        <g stroke='#0b0b0b'>
          <g>
            <rect x='278' y='244' width='9' height='39' rx='4.5' fill='#ff5a3c' strokeWidth='3.8'/>
          </g>
          <g fill='#fbe3c8'>
            <path fillRule='evenodd' strokeWidth='1.8' d='M284 252q32 12 65 12v26q-34-4-65-17Z M287 255.5v6.2l11 3.7v-6.6Z M301.5 259.8v6.7l11.5 3.3v-7.3Z M316.5 263.3v7.5l12.5 2.6v-8.1Z M332.5 265.8v8.2l13 2v-9.2Z M287 265v6l11 4.2v-6.6Z M301.5 269.7v6.7l11.5 3.7v-7.2Z M316.5 273.8v7.4l12.5 3v-7.8Z M332.5 277.1v7.9l13 2v-7.9Z'/>
            <path d='M284 248q32 11 65 11v7q-33 0-65-12Z' strokeWidth='2.8'/>
          </g>
          <g>
            <rect x='344' y='254' width='11' height='50' rx='5.5' fill='#ff5a3c' strokeWidth='4.3'/>
          </g>
        </g>
        <g stroke='#0b0b0b'>
          <g transform='rotate(12 549 251)' strokeWidth='3.8'>
            <rect x='546' y='229' width='6' height='69' rx='3' fill='#c9952a'/>
            <path d='M515 255q11-20 34-23 23 3 34 23-5 9-15 1-9 10-19 1-10 9-19-1-10 7-15-1Z' fill='#ff5a3c'/>
            <path d='M530 256q6-17 19-24-3 12 0 25-10 9-19-1Z' fill='#fbe3c8' strokeWidth='2.8'/>
            <path d='M549 232q15 9 19 24' fill='#ff5a3c' strokeWidth='2.8'/>
          </g>
          <g strokeWidth='2.8'>
            <path d='m565 288-3-12-4-2 1.5-3 5.5 2q1 .4 1.4 2l3 12Z' fill='#ff5a3c'/>
            <circle cx='577' cy='282' r='5.2' fill='#f7c948'/>
            <path d='M560 284q9-2 18 0l-2.6 14q-.4 3-3.4 3h-5q-3 0-3.6-3Z' fill='#f5a48c'/>
            <path d='M562 285q6-1.3 14 0l-.5 2.7q-6-1-13 .5Z' fill='#fbe3c8' stroke='none'/>
          </g>
        </g>
      <ellipse cx='186' cy='298' rx='23' ry='4' fill='#d3ad6b' />
      <ellipse cx='454' cy='298' rx='23' ry='4' fill='#d3ad6b' />
    </svg>
    {SPOTS.map((spot, index) => {
      const player = crew[picked[index] % crew.length]
      const face = <Face agent={player} size={92} className='h-auto w-full' />
      return <span key={spot} className={cn('beach-player absolute top-[66.2%] w-[14.375%]', index === 1 && 'beach-second', spot)}>
        {crew.length > 2 ? <Button type='button' variant='bare' aria-label={`Swap ${player.name}`} title={player.name} onClick={() => swap(index)} className='block w-full'>{face}</Button> : face}
      </span>
    })}
    <svg viewBox='0 0 640 340' aria-hidden className='pointer-events-none absolute inset-0 size-full overflow-visible'>
      <g className='beach-x'><g className='beach-y'><g className='beach-spin' strokeLinecap='round' strokeLinejoin='round' stroke='#0b0b0b'>
        <path d='M-15-7-6-16 7-14 16-4 13 9 3 16-10 13-16 3Z' fill='#fff' strokeWidth='4' />
        <path d='m-6-6 6 5 7-4M-5 7l5-8 6 7' fill='none' strokeWidth='2' opacity='.45' />
      </g></g></g>
    </svg>
  </div>
}
