const K = '#0b0b0b'

export const MOODS = ['looking', 'key', 'building', 'asleep', 'worried', 'party', 'surprised'] as const
export type Mood = (typeof MOODS)[number] | 'happy' | 'idle'

type Parts = { eyes?: string; mouth?: string; prop?: string }

const BODY = `<g class="c-body"><path d="M79.3 50.3Q81.8 58 78.1 64.9Q74.5 71.8 68.5 77.1Q62.6 82.4 53.9 82.7Q45.2 83.1 38.1 78.2Q31 73.4 29.7 65.7Q28.4 58 30.8 51Q33.2 44 39.2 38.4Q45.1 32.8 54.1 32.6Q63 32.3 69.9 37.5Q76.8 42.7 79.3 50.3Z" fill="#F2E3C6" stroke="${K}" stroke-width="4.5" stroke-linejoin="round"/><path d="M42 76q12 7 24 0" stroke="#c9b48a" stroke-width="5" fill="none" stroke-linecap="round" opacity=".6"/></g>`
const CHEEKS = '<ellipse cx="40" cy="62" rx="4" ry="2.5" fill="#EDB5AE"/><ellipse cx="68" cy="62" rx="4" ry="2.5" fill="#EDB5AE"/>'
const GLASSES = `<circle cx="45" cy="54" r="7" fill="#fff" fill-opacity=".35" stroke="${K}" stroke-width="2.6"/><circle cx="63" cy="54" r="7" fill="#fff" fill-opacity=".35" stroke="${K}" stroke-width="2.6"/><path d="M52 54h4" stroke="${K}" stroke-width="2.6"/>`
const CROWN = `<path d="M38 37l-2-16 10 8 8-13 8 13 10-8-2 16z" fill="#f7c948" stroke="${K}" stroke-width="3" stroke-linejoin="round"/><circle cx="54" cy="30" r="2.2" fill="#e4587e"/>`
const BOWTIE = `<g transform="translate(54 83)"><path d="M0 0l-11-6.5v13zM0 0l11-6.5v13z" fill="#e0382e" stroke="${K}" stroke-width="2.5" stroke-linejoin="round"/><rect x="-3.2" y="-3.6" width="6.4" height="7.2" rx="2" fill="#e0382e" stroke="${K}" stroke-width="2.2"/></g>`
const line = (d: string, width = 3) => `<path d="${d}" stroke="${K}" stroke-width="${width}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
const dot = (x: number, y: number, r = 3.2) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${K}"/>`
const star = (x: number, y: number, s = 1) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0-6Q1-1 6 0Q1 1 0 6Q-1 1-6 0Q-1-1 0-6Z" fill="#f7c948" stroke="${K}" stroke-width="2" stroke-linejoin="round"/>`
const JOY = line('M41 56q4-6 8 0M59 56q4-6 8 0')
const GRIN = `<path d="M49 64q5 8 10 0z" fill="${K}" stroke="${K}" stroke-width="2" stroke-linejoin="round"/>`
const SMILE = line('M48 65q6 5 12 -1', 2.6)

const PARTS: Record<Mood, Parts> = {
  idle: {},
  happy: { eyes: JOY, mouth: GRIN, prop: `<g class="c-prop">${star(88, 34)}${star(22, 40, 0.7)}</g>` },
  looking: {
    eyes: dot(47.5, 54) + dot(65.5, 54),
    mouth: line('M48 65q6 3 12 -1', 2.6),
    prop: `<g class="c-prop prop-sweep"><path d="M93 92l6 6" stroke="${K}" stroke-width="5" stroke-linecap="round"/><circle cx="88" cy="87" r="8" fill="#fff" fill-opacity=".85" stroke="${K}" stroke-width="4"/></g>`,
  },
  key: {
    eyes: dot(45, 54, 4.2) + dot(63, 54, 4.2) + '<circle cx="46.5" cy="52.5" r="1.4" fill="#fff"/><circle cx="64.5" cy="52.5" r="1.4" fill="#fff"/>',
    mouth: SMILE,
    prop: `<g class="c-prop prop-jig"><circle cx="92" cy="70" r="7" fill="#f7c948" stroke="${K}" stroke-width="3.6"/><circle cx="92" cy="70" r="2.2" fill="#fff" stroke="${K}" stroke-width="2"/><path d="M92 77v19M92 89h5M92 94h4" stroke="${K}" stroke-width="3.6" stroke-linecap="round"/></g>`,
  },
  asleep: {
    eyes: line('M41 55h8M59 55h8'),
    mouth: line('M50 66h8', 2.6),
    prop: `<g class="c-prop"><path class="prop-rise" d="M84 32h8l-8 9h8" stroke="${K}" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path class="prop-rise prop-late" d="M95 16h6l-6 7h6" stroke="${K}" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`,
  },
  building: {
    eyes: dot(45, 51.5) + dot(63, 51.5),
    mouth: SMILE,
    prop: `<g class="c-prop" fill="${K}">${[[80, 76], [88, 76], [96, 76], [84, 68], [92, 68]].map(([x, y]) => `<rect x="${x}" y="${y}" width="7" height="7" rx="1"/>`).join('')}<rect x="88" y="52" width="7" height="7" rx="1" transform="rotate(12 91.5 55.5)"/></g>`,
  },
  worried: {
    eyes: dot(45, 55) + dot(63, 55) + line('M39 45l8-3M69 45l-8-3', 2.6),
    mouth: line('M48 69q6-5 12 0', 2.6),
    prop: `<g class="c-prop prop-drip"><path d="M85 40q-5 7 0 10q5-3 0-10z" fill="#9ab7ff" stroke="${K}" stroke-width="2" stroke-linejoin="round"/></g>`,
  },
  surprised: {
    eyes: `<circle cx="45" cy="54" r="5.4" fill="#fff" stroke="${K}" stroke-width="2.4"/><circle cx="63" cy="54" r="5.4" fill="#fff" stroke="${K}" stroke-width="2.4"/>${dot(45, 54, 2.3)}${dot(63, 54, 2.3)}`,
    mouth: `<ellipse cx="54" cy="67" rx="3" ry="3.6" fill="${K}"/>`,
    prop: `<g class="c-prop">${line('M86 30v10M94 26v12', 3.6)}${dot(86, 46, 2)}${dot(94, 44, 2)}</g>`,
  },
  party: {
    eyes: JOY,
    mouth: GRIN,
    prop: `<g class="c-prop">${([[20, 30, '#e4587e', 20], [88, 26, '#3d8fdc', -15], [94, 46, '#64ae59', 30], [16, 56, '#f7c948', -25], [92, 66, '#e4587e', 10], [24, 18, '#b79cf2', 40]] as const).map(([x, y, color, turn]) => `<rect x="${x}" y="${y}" width="4" height="4" rx="1" fill="${color}" transform="rotate(${turn} ${x} ${y})"/>`).join('')}</g>`,
  },
}

export function hutArt(mood: Mood): string {
  const { eyes = dot(45, 54) + dot(63, 54), mouth = line('M48 66q7 1 12 -4', 2.6), prop = '' } = PARTS[mood]
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 8 100 100">${BODY}<g class="c-face">${CHEEKS}<g class="c-eyes">${eyes}</g><g class="c-mouth">${mouth}</g>${GLASSES}</g><g class="c-hat">${CROWN}</g>${BOWTIE}${prop}</svg>`
}
