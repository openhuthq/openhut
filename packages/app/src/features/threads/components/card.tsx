import { Children, createContext, useContext, useState } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import { Alert02Icon, ArrowUpRight01Icon, BarChartIcon, Calendar03Icon, CheckmarkCircle02Icon, Clock01Icon, File01Icon, Link01Icon, Location01Icon, Mail01Icon, Money03Icon, SourceCodeIcon, StarIcon, UserIcon } from '@hugeicons/core-free-icons'
import { createRenderer } from '@json-render/react'
import { cardCatalog, type CARD_ICONS, type CARD_STATUSES } from '@openhut/common/cards/card.ts'
import { Button, ButtonRow } from '@/components/ui/button'
import { isBrand } from '@/config/brand-icons'
import { Glyph } from '@/components/glyph'
import { integration } from '@/config/catalog'
import { ZoomImage } from '@/features/threads/components/image-viewer'
import { staysWhole } from '@/features/threads/table-fit'
import { ChatCard, CardBody, CardHead, FieldRow, Fields, type CardTone } from '@/components/chat-card'
import { I } from '@/components/ui/icon'
import { Md } from '@/components/markdown'
import { cn } from '@/lib/utils'

type CardIcon = typeof CARD_ICONS[number]
type CardStatus = typeof CARD_STATUSES[number]

export const CardReply = createContext<((text: string) => boolean) | undefined>(undefined)

const IN_VIEW = 4
const VARIANTS = { primary: 'default', danger: 'destructive' } as const

const ICON: Record<CardIcon, IconSvgElement> = { place: Location01Icon, time: Clock01Icon, date: Calendar03Icon, star: StarIcon, link: Link01Icon, person: UserIcon, file: File01Icon, code: SourceCodeIcon, chart: BarChartIcon, alert: Alert02Icon, check: CheckmarkCircle02Icon, money: Money03Icon, mail: Mail01Icon }
const TONE: Record<CardStatus, CardTone> = { needs_you: 'needs', done: 'done', info: 'info', failed: 'failed' }
// A whole number that could be a year reads as one: 2026, not 2,026.
const numberOf = (value: number) => Number.isInteger(value) && value >= 1900 && value < 2100 ? String(value) : value.toLocaleString('en', { maximumFractionDigits: 6 })
const STATUS: Record<CardStatus, string> = { needs_you: 'Waiting for an answer', done: 'Done', info: '', failed: 'Failed' }

export const MessageCard = createRenderer(cardCatalog, {
  Card: ({ element: { props }, children }) => {
    const brand = props.brand && isBrand(props.brand) ? props.brand : undefined
    const tone = props.status ? TONE[props.status] : 'info'
    const line = [props.status && STATUS[props.status], props.subtitle].filter(Boolean).join(' · ') || (brand && integration(brand)?.short)
    const icon = brand ? <Glyph name={brand} size={18} /> : props.icon ? <I icon={ICON[props.icon]} size={18} /> : undefined
    const head = <>
      <CardHead icon={props.image ? undefined : icon} tone={tone} title={<Md text={props.title} inline />} status={line && <Md text={line} inline />} />
      {Children.count(children) > 0 && <CardBody>{children}</CardBody>}
    </>
    if (!props.image) return <ChatCard>{head}</ChatCard>
    return <ChatCard className="grid grid-cols-[minmax(0,1fr)] sm:grid-cols-[180px_minmax(0,1fr)]">
      <img src={props.image} alt="" className="h-40 w-full object-cover sm:h-full sm:min-h-full" />
      <div className="flex min-w-0 flex-col">{head}</div>
    </ChatCard>
  },
  Text: ({ element: { props } }) => <Md text={props.content} compact className="text-caption!" />,
  Fields: ({ children }) => <Fields>{children}</Fields>,
  Field: ({ element: { props } }) => <FieldRow label={props.label}>{typeof props.value === 'string' ? <Md text={props.value} inline /> : props.value}</FieldRow>,
  Meta: ({ element: { props } }) => <span className="flex min-w-0 items-center gap-2 text-caption text-mute">{props.icon && <I icon={ICON[props.icon]} size={14} className="shrink-0" />}<span className="min-w-0"><Md text={props.text} inline /></span></span>,
  Table: ({ element: { props } }) => <div className="msg-t compact card-table"><div className="table-scroll"><table>
    <thead><tr>{props.headers.map((header, i) => <th key={i} className={typeof props.rows[0]?.[i] === 'number' ? 'text-right!' : undefined}>{header}</th>)}</tr></thead>
    <tbody>{props.rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c} className={cn(typeof cell === 'number' && 'text-right!', typeof cell === 'string' && staysWhole(cell) && 'whitespace-nowrap!')}>{typeof cell === 'string' ? <Md text={cell} inline /> : numberOf(cell)}</td>)}</tr>)}</tbody>
  </table></div></div>,
  Chart: ({ element: { props } }) => {
    const top = Math.max(...props.values.map(Math.abs), 1)
    return <figure className="m-0 flex flex-col gap-1.5">
      <figcaption className="text-caption font-medium text-ink">{props.title}</figcaption>
      {props.labels.map((label, i) => <div key={i} className="grid grid-cols-[minmax(0,90px)_1fr_auto] items-center gap-2 text-caption">
        <span className="truncate text-mute">{label}</span>
        <span className="flex h-2.5">
          <span className="rounded-sm bg-primary" style={{ flexGrow: Math.abs(props.values[i] ?? 0) }} />
          <span style={{ flexGrow: top - Math.abs(props.values[i] ?? 0) }} />
        </span>
        <span className="text-ink tabular-nums">{numberOf(props.values[i] ?? 0)}</span>
      </div>)}
    </figure>
  },
  Image: ({ element: { props } }) => <ZoomImage src={props.url} name={props.alt ?? ''} className="rounded-md" />,
  Divider: () => <hr className="m-0 border-0 border-t border-hair" />,
  Actions: ({ children }) => {
    const [all, showAll] = useState(false)
    const buttons = Children.toArray(children)
    const more = !all && buttons.length > IN_VIEW
    return <ButtonRow>
      {more ? buttons.slice(0, IN_VIEW) : buttons}
      {more && <Button size="sm" variant="quiet" onClick={() => showAll(true)}>More</Button>}
    </ButtonRow>
  },
  Button: ({ element: { props } }) => {
    const reply = useContext(CardReply)
    return <Button size="sm" variant={props.style ? VARIANTS[props.style] : 'secondary'} disabled={!reply} onClick={() => reply?.(props.label)}>{props.label}</Button>
  },
  LinkButton: ({ element: { props } }) => <Button variant="secondary" size="sm" href={props.url} target="_blank" rel="noreferrer">{props.label}<I icon={ArrowUpRight01Icon} size={13} className="text-mute" /></Button>,
  Connect: ({ element: { props } }) => {
    const brand = props.brand && isBrand(props.brand) ? props.brand : undefined
    return <div className="flex min-w-0 items-center gap-3">
      <span className="grid size-6 shrink-0 place-items-center">{brand && <Glyph name={brand} size={20} />}</span>
      <span className="min-w-0 flex-1 truncate text-sm"><span className="text-ink">{props.title}</span>{props.subtitle && <span className="text-mute"> · {props.subtitle}</span>}</span>
    </div>
  },
})
