import type { ReactElement } from 'react'

const ink = '#0b0b0b'
const straw = '#f7c948'
const cream = '#fbe3c8'
const coral = '#ff5a3c'
const gray = '#d4d4d8'

function Mascot() {
  return <g transform='translate(0 10) scale(.85)'>
    <rect x='27' y='53' width='54' height='45' rx='10' fill={cream} strokeWidth='5.5' />
    <path d='M54 20 92 56q3 6-4 6H20q-7 0-4-6z' fill={straw} strokeWidth='5.5' />
    <path d='M37 41q4.5 4 9 0t9 0 9 0 9 0M25 52q4.8 4 9.7 0t9.7 0 9.7 0 9.7 0 9.7 0 9.7 0' strokeOpacity='.23' strokeWidth='2.8' />
    <path d='M54 20V9.5' strokeWidth='3.4' />
    <path d='M55.5 9 69 13.5 55.5 18z' fill={coral} />
    <g fill={coral} fillOpacity='.44' stroke='none'>
      <ellipse cx='37' cy='83' rx='4.3' ry='2.7' />
      <ellipse cx='71' cy='83' rx='4.3' ry='2.7' />
    </g>
    <g transform='translate(2 0)' stroke='none'>
      <ellipse cx='44' cy='76' rx='5.2' ry='6.2' fill={ink} />
      <ellipse cx='64' cy='76' rx='5.2' ry='6.2' fill={ink} />
      <circle cx='46' cy='73.5' r='2.1' fill='#fff' />
      <circle cx='66' cy='73.5' r='2.1' fill='#fff' />
    </g>
    <path d='M49.5 85q4.5 4 9 0' />
  </g>
}

export const usageScene: ReactElement = <>
  <g fill='none' stroke={ink} strokeWidth='3' strokeLinecap='round' strokeLinejoin='round'>
    <Mascot />
    <path d='M85 47v43h55' />
    <path d='M91 61h43' stroke={gray} strokeWidth='2' strokeDasharray='3 5' />
    <g strokeWidth='2.5'>
      <rect x='93' y='84' width='9' height='6' rx='2' fill={straw} />
      <rect x='108' y='76' width='9' height='14' rx='2' />
      <rect x='123' y='80' width='9' height='10' rx='2' />
    </g>
    <g transform='rotate(12 142 86)' strokeWidth='2.5'>
      <circle cx='142' cy='86' r='8' fill={straw} />
      <path d='m140 84 2-2v8' />
    </g>
  </g>
</>
