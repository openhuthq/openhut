import type { ReactNode } from 'react'
import { parseCsv } from '@openhut/common/threads/csv.ts'
import { pretty } from '@openhut/common/threads/json.ts'
import { Colored } from '@/components/code-block'
import { Md, OutLink } from '@/components/markdown'

const TEXT = new Set(['md', 'markdown', 'txt', 'json', 'csv', 'tsv', 'log', 'yaml', 'yml', 'toml', 'xml', 'html', 'css', 'js', 'ts', 'tsx', 'py', 'sh', 'sql'])
export const MAX_TEXT = 200_000
const MAX_COLORED = 50_000

export const extOf = (path: string) => path.slice(path.lastIndexOf('.') + 1).toLowerCase()
export const isText = (path: string) => TEXT.has(extOf(path))

export function TextView({ name, text, cut }: { name: string; text: string; cut: boolean }) {
  return <>
    {cut && <p role="status" className="m-0 border-b border-hair px-4 py-2.5 text-caption text-mute">Only the start of this file is shown. Download it to see the rest.</p>}
    <Words ext={extOf(name)} text={text} />
  </>
}

function Words({ ext, text }: { ext: string; text: string }) {
  if (ext === 'md' || ext === 'markdown') return <div className="mx-auto max-w-[760px] px-4 py-5 phone:pt-1"><Md text={text} className="doc" /></div>
  if (ext === 'csv' || ext === 'tsv') {
    const [head = [], ...rows] = parseCsv(text)
    return <FullTable><thead><tr>{head.map((cell, index) => <th key={index}>{cell}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, at) => <td key={at}>{/^https?:\/\/\S+$/.test(cell) ? <OutLink href={cell}>{cell}</OutLink> : cell}</td>)}</tr>)}</tbody></FullTable>
  }
  return <pre className="m-0 p-4 phone:pt-1 font-mono text-xs/[18px] whitespace-pre-wrap text-body [overflow-wrap:anywhere]"><Colored code={ext === 'json' ? pretty(text) : text} lang={text.length > MAX_COLORED ? '' : ext} /></pre>
}

export function FullTable({ children }: { children: ReactNode }) {
  return <div className="msg-t table-full p-4 phone:pt-1"><div className="table-scroll phone:my-0"><table>{children}</table></div></div>
}
