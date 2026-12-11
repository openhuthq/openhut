import { BrowserIcon, DashboardSquare01Icon, File01Icon, FlashIcon, Globe02Icon, InboxIcon, KanbanIcon, MessageAdd01Icon, Message01Icon, Mic01Icon, Moon02Icon, SecurityCheckIcon, ServerStack01Icon, Settings02Icon, SmartPhone01Icon, SparklesIcon } from '@hugeicons/core-free-icons'
import { iconSvg } from '../../../app/src/components/ui/icon-svg.ts'

export type Entry = { id: string; date: string; when: string; title: string; text: string; icon: string[] }

export const MARKER = '<!-- changelog:latest -->'
const SHOWN = 6
const ICONS = {
  board: KanbanIcon,
  browser: BrowserIcon,
  dashboard: DashboardSquare01Icon,
  file: File01Icon,
  flash: FlashIcon,
  globe: Globe02Icon,
  inbox: InboxIcon,
  message: Message01Icon,
  'message-add': MessageAdd01Icon,
  mic: Mic01Icon,
  moon: Moon02Icon,
  phone: SmartPhone01Icon,
  security: SecurityCheckIcon,
  server: ServerStack01Icon,
  settings: Settings02Icon,
  sparkle: SparklesIcon,
}
const FALLBACK = `<span class="nw-mark">${iconSvg(SparklesIcon, 16)}</span>`

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const plain = (html: string) => html.replace(/<a\b[\s\S]*?<\/a>/g, '').replace(/<[^>]+>/g, '').replace(/&rsquo;|&#8217;/g, '’').replace(/&ldquo;/g, '“').replace(/&rdquo;/g, '”').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

export function changelogEntries(html: string): Entry[] {
  return [...html.matchAll(/<article class="item[^"]*" id="([^"]+)"(?: data-icon="([^"]*)")?>([\s\S]*?)<\/article>/g)].flatMap(([, id, icon = '', body]) => {
    const time = body.match(/<time datetime="([^"]+)">([^<]+)<\/time>/)
    const title = body.match(/<h2>([\s\S]*?)<\/h2>/)
    const text = body.match(/<\/h2>\s*<p>([\s\S]*?)<\/p>/)
    if (!time || !title) throw new Error(`The changelog entry ${id} needs a date and a title.`)
    if (!text) return []
    return [{ id, date: time[1], when: time[2].replace(/,\s*\d{4}$/, ''), title: plain(title[1]), text: plain(text[1]), icon: icon.split(/\s+/).filter(Boolean) }]
  })
}

function mark({ token, brands, faces }: { token: string; brands: Set<string>; faces: Set<string> }) {
  const [kind, name = ''] = token.split(':')
  if (kind === 'brand' && brands.has(name)) return `<span class="nw-mark"><svg class="lg" width="16" height="16"><use href="#lg-${name}"/></svg></span>`
  if (kind === 'icon' && name in ICONS) return `<span class="nw-mark">${iconSvg(ICONS[name as keyof typeof ICONS], 16)}</span>`
  if (kind === 'face' && faces.has(name)) return `<img class="nw-mark nw-face" src="/faces/${name}.svg" alt="" width="28" height="28" loading="lazy">`
  if (kind === 'hut') return '<img class="nw-mark nw-face" src="/hut.svg" alt="" width="28" height="28" loading="lazy">'
  return undefined
}

export function visualOf({ icon, brands, faces }: { icon: string[]; brands: Set<string>; faces: Set<string> }) {
  const marks = icon.flatMap((token) => mark({ token, brands, faces }) ?? []).slice(0, 3)
  return `<span class="nw-ico" aria-hidden="true">${marks.length ? marks.join('') : FALLBACK}</span>`
}

export function whatsNew({ changelog, home, faces }: { changelog: string; home: string; faces: string[] }) {
  const brands = new Set([...home.matchAll(/<symbol id="lg-([a-z0-9-]+)"/g)].map(([, name]) => name))
  const known = new Set(faces)
  const cards = changelogEntries(changelog).slice(0, SHOWN).map((entry, index, shown) => `<li${shown[index - 1]?.date === entry.date ? ' class="nw-same"' : ''}><time datetime="${entry.date}">${esc(entry.when)}</time><a class="nw-card" href="/changelog#${entry.id}">${visualOf({ icon: entry.icon, brands, faces: known })}<b>${esc(entry.title)}</b><span>${esc(entry.text)}</span></a></li>`).join('')
  return `<ol class="nw">${cards}</ol>`
}
