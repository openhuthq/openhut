import { Fragment, useEffect, useState } from 'react'
import type { ExtraProps } from 'react-markdown'
import type { ThemedToken } from 'shiki/core'
import { CopyButton } from '@/components/copy-button'
import { useLook, type Look } from '@/lib/theme'
import { cn } from '@/lib/utils'

type Lit = { code: string; look: Look; lines: ThemedToken[][] }

let worker: Worker | undefined
let next = 0
const waiting = new Map<number, (lines: ThemedToken[][] | undefined) => void>()

function tokens({ code, lang, look }: { code: string; lang: string; look: Look }): Promise<ThemedToken[][] | undefined> {
  worker ??= Object.assign(new Worker(new URL('../lib/highlight-worker.ts', import.meta.url), { type: 'module' }), {
    onmessage: ({ data }: MessageEvent<{ id: number; lines?: ThemedToken[][] }>) => { waiting.get(data.id)?.(data.lines); waiting.delete(data.id) },
  })
  const id = next++
  worker.postMessage({ id, code, lang, look })
  return new Promise((resolve) => waiting.set(id, resolve))
}

export function fenceOf(node: ExtraProps['node']) {
  const code = node?.children.find((child) => child.type === 'element' && child.tagName === 'code')
  if (code?.type !== 'element') return { code: '', lang: '' }
  const classes = code.properties.className
  const lang = Array.isArray(classes) ? String(classes.find((each) => String(each).startsWith('language-')) ?? '').slice(9) : ''
  const text = code.children.map((child) => child.type === 'text' ? child.value : '').join('')
  return { code: text.replace(/\n$/, ''), lang: lang.toLowerCase() }
}

const PLAIN = ['plaintext', 'text', 'txt']
const WORDS = ['markdown', 'md']

export function Colored({ code, lang }: { code: string; lang: string }) {
  const look = useLook()
  const [lit, setLit] = useState<Lit>()
  useEffect(() => {
    if (!lang) return
    // While code streams in, colors for a slightly older text still fit its start, so an answer that comes late counts.
    tokens({ code, lang, look }).then((lines) => { if (lines) setLit({ code, look, lines }) }, () => {})
  }, [code, lang, look])
  if (!lit || lit.look !== look || !code.startsWith(lit.code)) return code
  return <>{lit.lines.map((line, index) => <Fragment key={index}>{index > 0 && '\n'}{line.map((token, at) => <span key={at} style={{ color: token.color }}>{token.content}</span>)}</Fragment>)}{code.slice(lit.code.length)}</>
}

export function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const named = lang && !PLAIN.includes(lang)
  return <div dir="ltr" data-words={WORDS.includes(lang) || undefined} className={cn('code-block', !named && 'flex flex-row-reverse items-start [&>pre]:min-w-0 [&>pre]:flex-1')}>
    {named ? <div className="code-head"><span>{lang}</span><CopyButton text={code} label="Copy" variant="ghost" className="text-mute" /></div> : <CopyButton text={code} name="Copy" variant="ghost" size="icon-sm" className="m-1 text-mute" />}
    <pre dir={named && !WORDS.includes(lang) ? undefined : 'auto'}><code><Colored code={code} lang={lang} /></code></pre>
  </div>
}
