import { cn } from '@/lib/utils'

type Position = { x: number; y: number }

const lights = [[53, 44], [155, 63], [257, 72], [359, 73], [461, 66], [563, 49], [665, 24]]

function StringLights({ asleep }: { asleep?: boolean }) {
  return <g className='fill-[#DDB99F] dark:fill-[#624350]'>
    <path d='M-160 -24C160 104 480 104 800 -24V-20C480 108 160 108 -160 -20Z' />
    {lights.map(([x, y]) => <g key={x} transform={`translate(${x} ${y})`}>
      <rect x='-5' y='-1' width='10' height='15' rx='4' />
      <circle cy='22' r='11' />
      <g className={cn('motion-safe:transition-opacity motion-safe:duration-1000', asleep ? 'opacity-30' : 'opacity-100')}>
        <circle cy='20' r='21' className='fill-[#FFF8DF]/40 dark:fill-[#FFB367]/15' />
        <circle cy='20' r='11' className='fill-[#FFDA98] dark:fill-[#FFD89B]' />
      </g>
    </g>)}
  </g>
}

function Ledge({ x, y, width }: Position & { width: number }) {
  return <g>
    <rect x={x} y={y + 6} width={width} height='17' rx='8.5' className='fill-[#E3B69F] dark:fill-[#412B36]' />
    <rect x={x} y={y} width={width} height='17' rx='8.5' className='fill-[#F1CDB1] dark:fill-[#624251]' />
  </g>
}

function ArchedWindow({ x, y }: Position) {
  return <g transform={`translate(${x} ${y})`} className='fill-[#FFFAF0] dark:fill-[#674956]'>
    <path d='M-132 136V0C-132 -73 -73 -132 0 -132S132 -73 132 0V136Z' />
    <path className='fill-[#CFE8EF] dark:fill-[#2C3459]' d='M-114 136V0C-114 -63 -63 -114 0 -114S114 -63 114 0V136Z' />
    <path className='fill-[#BBD9E5] dark:fill-[#222945]' d='M-114 0C-114 -63 -63 -114 0 -114S114 -63 114 0V9C114 -54 63 -105 0 -105S-114 -54 -114 9Z' />
    <circle cx='50' cy='-39' r='32' className='fill-[#FFDF99] dark:fill-none' />
    <path className='fill-[#F5FBF8] dark:fill-none' d='M-90 -18C-104 -18 -102 -36 -86 -36C-81 -56 -54 -57 -48 -39C-28 -44 -19 -18 -36 -18Z' />
    <g className='fill-none dark:fill-[#FFE7B7]'>
      <path d='M54 -71C44 -50 59 -29 81 -32C78 -17 65 -7 50 -7C32 -7 18 -21 18 -39S34 -73 54 -71Z' />
      <path d='M-47 -79Q-46 -70 -39 -69Q-46 -68 -47 -59Q-48 -68 -55 -69Q-48 -70 -47 -79ZM72 34Q73 41 79 42Q73 43 72 50Q71 43 65 42Q71 41 72 34Z' />
      <circle cx='-84' cy='-29' r='3' />
      <circle cx='-25' cy='-22' r='2.5' />
      <circle cx='28' cy='43' r='3' />
    </g>
    <path className='fill-[#BDDABF] dark:fill-[#374967]' d='M-114 67C-91 54 -74 48 -46 48C14 48 48 93 114 97V136H-114Z' />
    <rect x='-6' y='-115' width='12' height='251' />
    <rect x='-115' y='4' width='230' height='12' />
    <Ledge x={-148} y={134} width={296} />
  </g>
}

function Plant({ x, y }: Position) {
  return <g transform={`translate(${x} ${y})`}>
    <path className='fill-[#E9AC93] dark:fill-[#80505A]' d='M-32 -43H32L28 -15C26 -5 20 0 10 0H-10C-20 0 -26 -5 -28 -15Z' />
    <rect x='-36' y='-51' width='72' height='15' rx='7.5' className='fill-[#F2BDA4] dark:fill-[#99605F]' />
    <g className='fill-[#91B9A0] dark:fill-[#365352]'>
      <path d='M-8 -49C-41 -49 -54 -26 -54 13C-54 48 -76 53 -72 85L-67 84C-70 54 -48 50 -48 13C-48 -21 -36 -41 -8 -41Z' />
      <path d='M-6 -44C-28 -47 -50 -81 -35 -88C-19 -96 -3 -70 -6 -44ZM2 -44C5 -72 43 -89 47 -72C52 -54 20 -41 2 -44Z' />
      <path d='M-45 -20C-68 -33 -96 -5 -87 6C-78 17 -52 2 -45 -20ZM-62 43C-45 39 -27 65 -37 73C-47 81 -67 61 -62 43Z' />
    </g>
    <g className='fill-[#ADD0A9] dark:fill-[#4D7064]'>
      <path d='M-3 -43C-16 -67 -6 -109 13 -104C33 -99 18 -55 -3 -43ZM-10 -45C-42 -33 -71 -44 -64 -58C-57 -72 -25 -63 -10 -45Z' />
      <path d='M-5 -46C12 -58 39 -45 35 -33C31 -21 8 -27 -5 -46ZM-52 -5C-34 -7 -20 20 -28 28C-36 36 -57 18 -52 -5Z' />
      <path d='M-51 21C-74 15 -97 39 -89 49C-81 59 -55 42 -51 21ZM-70 66C-88 74 -90 103 -77 106C-64 109 -55 83 -70 66Z' />
    </g>
  </g>
}

function Clock({ x, y }: Position) {
  return <g transform={`translate(${x} ${y})`} className='fill-[#8BAFA7] dark:fill-[#466266]'>
    <rect x='-23' y='-15' width='14' height='15' rx='5' />
    <rect x='9' y='-15' width='14' height='15' rx='5' />
    <circle cy='-38' r='37' />
    <circle cy='-38' r='29' className='fill-[#FFFAE9] dark:fill-[#B19B89]' />
    <g className='fill-[#A16F62] dark:fill-[#4F3542]'>
      <rect x='-3' y='-54' width='6' height='19' rx='3' transform='rotate(-58 0 -38)' />
      <rect x='-3' y='-60' width='6' height='25' rx='3' transform='rotate(38 0 -38)' />
      <circle cy='-38' r='4.5' />
    </g>
  </g>
}

function ModelHut({ x, y }: Position) {
  return <g transform={`translate(${x} ${y})`}>
    <path className='fill-[#F6D396] dark:fill-[#936257]' d='M-32 -40L0 -64L32 -40V-11Q32 0 21 0H-21Q-32 0 -32 -11Z' />
    <path className='fill-[#D9957C] dark:fill-[#623942]' d='M17 -53V-66Q17 -70 21 -70H26Q30 -70 30 -66V-44ZM2 0V-18C2 -31 21 -31 21 -18V0Z' />
    <path className='fill-[#EDA487] dark:fill-[#A75B57]' d='M-40 -46L-6 -74Q0 -79 6 -74L40 -46C48 -39 39 -27 31 -33L0 -58L-31 -33C-39 -27 -48 -39 -40 -46Z' />
    <rect x='-21' y='-29' width='14' height='15' rx='4' className='fill-[#FFF7DE] dark:fill-[#FFCD86]' />
  </g>
}

export function Room({ asleep, className }: { asleep?: boolean; className?: string }) {
  return <svg viewBox='0 0 720 810' preserveAspectRatio='xMidYMax slice' aria-hidden='true' className={cn('size-full', className)}>
    <rect x='-400' width='1520' height='900' className='fill-[#FBEFE6] dark:fill-[#231B22]' />
    <rect x='-400' y='473' width='1520' height='427' className='fill-[#F7E3D5] dark:fill-[#30232D]' />
    <path className='fill-[#F0D1BD] dark:fill-[#402C36]' d='M-400 735C-206 735 -40 610 360 610S926 735 1120 735V900H-400Z' />
    <ellipse cx='360' cy='780' rx='317' ry='96' className='fill-[#E3AF9F] dark:fill-[#4D303F]' />
    <ellipse cx='360' cy='771' rx='317' ry='96' className='fill-[#EDBEAD] dark:fill-[#603C4A]' />
    <StringLights asleep={asleep} />
    <ArchedWindow x={513} y={254} />
    <Ledge x={66} y={230} width={246} />
    <Plant x={132} y={230} />
    <rect x='199' y='161' width='24' height='69' rx='6' className='fill-[#D8AFB2] dark:fill-[#794857]' />
    <path d='M199 173H223V178H199ZM199 213H223V218H199Z' className='fill-[#F6D6CF] dark:fill-[#AB7375]' />
    <rect x='223' y='144' width='26' height='86' rx='6' className='fill-[#A9BCD3] dark:fill-[#495375]' />
    <rect x='229' y='156' width='14' height='22' rx='4' className='fill-[#E6EFF4] dark:fill-[#8586A3]' />
    <rect x='248' y='161.5' width='23' height='72' rx='6' transform='rotate(-14 248 161.5)' className='fill-[#F2CD8B] dark:fill-[#936A52]' />
    <Ledge x={115} y={367} width={216} />
    <Clock x={174} y={367} />
    <ModelHut x={267} y={367} />
  </svg>
}
