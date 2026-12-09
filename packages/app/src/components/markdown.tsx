import { Fragment, memo, Suspense, type ReactNode } from 'react'
import Markdown, { type Components, type ExtraProps, type Options } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ArrowUpRight01Icon } from '@hugeicons/core-free-icons'
import { lazyRetry } from '@/components/error-boundary'
import { isBrand, type BrandName } from '@/components/brand-icons'
import { Glyph } from '@/components/glyph'
import { I } from '@/components/kit'
import { ICONS } from '@/components/icons'
import { BASE as HUT_BASE, hutPage } from '@/lib/base'
import { bullets } from '@/lib/markdown'
import { cn } from '@/lib/utils'

const CodeBlock = lazyRetry(() => import('@/components/code-block').then((module) => module.CodeBlock))

export function Code({ node, children }: ExtraProps & { children?: ReactNode }) {
  return <Suspense fallback={<pre>{children}</pre>}><CodeBlock node={node} /></Suspense>
}

export function WideTable({ children }: { children?: ReactNode }) {
  return <div className="table-scroll"><table>{children}</table></div>
}

export function TaskBox({ checked }: { checked?: boolean }) {
  return <span className={cn('task-box', checked && 'done')} role="img" aria-label={checked ? 'Done' : 'Not done'}>{checked && ICONS.check}</span>
}

export type LinkRef = { brand: BrandName | undefined; label: string }

export function linkRef(href: string): LinkRef | undefined {
  if (!URL.canParse(href) || !/^https?:/.test(href)) return undefined
  const url = new URL(href)
  const host = url.hostname.replace(/^www\./, '')
  const brand = host.split('.').find(isBrand)
  const parts = url.pathname.split('/').filter(Boolean)
  if (brand === 'github' && parts.length >= 4 && /^(pull|issues)$/.test(parts[2] ?? '')) return { brand, label: `${parts[1]}#${parts[3]}` }
  const issue = parts.find((part) => /^[A-Z][A-Z0-9]+-\d+$/.test(part))
  if (issue) return { brand, label: issue }
  return { brand, label: shortUrl(href) }
}

export function shortUrl(href: string) {
  const short = href.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
  return short.length > 40 ? `${short.slice(0, 38)}…` : short
}

export function OutLink({ href, children }: { href?: string; children?: ReactNode }) {
  const bare = href !== undefined && children === href
  const ref = href === undefined ? undefined : linkRef(href)
  const away = href !== undefined && hutPage({ url: href, here: location.href, base: HUT_BASE }) ? {} : { target: '_blank', rel: 'noreferrer' }
  if (ref?.brand) return <a href={href} {...away} className="link-chip"><Glyph name={ref.brand} size={14} />{bare ? ref.label : children}</a>
  return <a href={href} {...away}>{bare && ref ? ref.label : children}{bare && <I icon={ArrowUpRight01Icon} size={12} className="ml-0.5 inline align-[-1px] text-mute" />}</a>
}

const BASE: Components = { a: OutLink, pre: Code, input: TaskBox, table: WideTable }
const INLINE: Components = { ...BASE, p: ({ children }) => <Fragment>{children}</Fragment> }

export const Md = memo(function Md({ text, compact, inline, components, plugins, className }: { text: string; compact?: boolean; inline?: boolean; components?: Components; plugins?: Options['remarkPlugins']; className?: string }) {
  const body = <Markdown remarkPlugins={plugins ?? [remarkGfm]} components={{ ...inline ? INLINE : BASE, ...components }}>{bullets(text)}</Markdown>
  if (inline) return <span className="msg-t inline">{body}</span>
  return <div className={cn('msg-t', compact && 'compact', className)}>{body}</div>
})
