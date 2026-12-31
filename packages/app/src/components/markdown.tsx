import { Children, Fragment, isValidElement, memo, type ReactNode } from 'react'
import type { ExtraProps } from 'react-markdown'
import type { MarkdownExtension } from '@tanstack/markdown'
import { Markdown, type MarkdownComponents } from '@tanstack/markdown/react'
import { autolinksExtension } from '@tanstack/markdown/extensions/autolinks'
import { streamingMarkdownExtension } from '@tanstack/markdown/extensions/streaming'
import { ArrowUpRight01Icon } from '@hugeicons/core-free-icons'
import { CodeBlock, fenceOf } from '@/components/code-block'
import { CopyButton } from '@/components/copy-button'
import { linkRef } from '@/components/link-ref'
import { Glyph } from '@/components/glyph'
import { I } from '@/components/ui/icon'
import { ICONS } from '@/components/icons'
import { BASE as HUT_BASE, hutPage } from '@/lib/base'
import { linkPlain } from '@openhut/common/threads/plain-links.ts'
import { bareSources } from '@/lib/bare-sources'
import { bullets } from '@/lib/markdown'
import { cn } from '@/lib/utils'

export function Code({ node, children, 'data-lang': lang }: ExtraProps & { children?: ReactNode; 'data-lang'?: string }) {
  const inner = isValidElement<{ children?: ReactNode }>(children) ? Children.toArray(children.props.children).join('') : undefined
  const fence = node || inner === undefined ? fenceOf(node) : { code: inner, lang: lang?.toLowerCase() ?? '' }
  if (fence.lang === 'message') return <div className="code-block px-4 py-3">
    <CopyButton text={fence.code} label="Copy" variant="ghost" className="float-right -mt-1.5 -mr-2.5 ml-3 text-mute" />
    <Md text={fence.code} compact />
  </div>
  return <CodeBlock {...fence} />
}

export const EXTENSIONS: MarkdownExtension[] = [autolinksExtension(), streamingMarkdownExtension(), tree({ name: 'plain-links', change: linkPlain }), tree({ name: 'bare-sources', change: bareSources })]

export function tree({ name, change }: { name: string; change: (node: { type: string }) => void }): MarkdownExtension {
  return { name, transformDocument: (document) => { change(document) } }
}

export function Rendered({ text, components, extensions }: { text: string; components: MarkdownComponents; extensions?: MarkdownExtension[] }) {
  return <Markdown frontmatter={false} headingIds={false} extensions={extensions ?? EXTENSIONS} components={components}>{text}</Markdown>
}

export function WideTable({ children }: { children?: ReactNode }) {
  return <div className="table-scroll"><table>{children}</table></div>
}

const InlineCode = ({ children }: { children?: ReactNode }) => <code dir="ltr">{children}</code>

export function TaskBox({ checked }: { checked?: boolean }) {
  return <span className={cn('task-box', checked && 'done')} role="img" aria-label={checked ? 'Done' : 'Not done'}>{checked && ICONS.check}</span>
}

// The live reader puts each word in a span of its own, and the other one gives a list of words.
export const wordsIn = (node: ReactNode): string => Children.toArray(node).map((each) => isValidElement<{ children?: ReactNode }>(each) ? wordsIn(each.props.children) : each).join('')

export function OutLink({ href, children }: { href?: string; children?: ReactNode }) {
  const bare = href !== undefined && wordsIn(children) === href
  const ref = href === undefined ? undefined : linkRef(href)
  const inside = href !== undefined && hutPage({ url: href, here: location.href, base: HUT_BASE })
  const away = inside ? {} : { target: '_blank', rel: 'noreferrer' }
  if (ref?.brand && (bare || !inside)) return <a href={href} {...away} className="link-chip"><Glyph name={ref.brand} size={14} /><span className="min-w-0 truncate">{bare ? ref.label : children}</span></a>
  return <a href={href} {...away}>{bare && ref ? ref.label : children}{bare && <I icon={ArrowUpRight01Icon} size={12} className="ml-0.5 inline align-[-1px] text-mute" />}</a>
}

// Bullets, numbers and a quote's bar go on the side its own words start from.
export const SIDES = {
  ul: ({ children }: { children?: ReactNode }) => <ul dir="auto">{children}</ul>,
  ol: ({ start, children }: { start?: number; children?: ReactNode }) => <ol dir="auto" start={start}>{children}</ol>,
  blockquote: ({ children }: { children?: ReactNode }) => <blockquote dir="auto">{children}</blockquote>,
}
const BASE: MarkdownComponents = { ...SIDES, a: OutLink, code: InlineCode, pre: Code, input: TaskBox, table: WideTable }
const INLINE: MarkdownComponents = { ...BASE, p: ({ children }: { children?: ReactNode }) => <Fragment>{children}</Fragment> }

export const Md = memo(function Md({ text, compact, inline, components, extensions, className }: { text: string; compact?: boolean; inline?: boolean; components?: MarkdownComponents; extensions?: MarkdownExtension[]; className?: string }) {
  const body = <Rendered text={bullets(text)} extensions={extensions} components={{ ...inline ? INLINE : BASE, ...components }} />
  if (inline) return <span className="msg-t said inline">{body}</span>
  return <div dir="auto" className={cn('msg-t', compact && 'compact', className)}>{body}</div>
})
