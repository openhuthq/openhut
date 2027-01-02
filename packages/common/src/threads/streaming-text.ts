import { HALF_TAG } from './tags.ts'

const FENCE = /^\s{0,3}(```|~~~)/
const ROW = /^\s{0,3}\|/
const DELIMITER = /^\s{0,3}\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/

export function settled(text: string): string {
  const lines = text.split('\n')
  if (lines.filter((line) => FENCE.test(line)).length % 2 === 1) return text
  const done = lines.slice(0, -1)
  let start = done.length
  while (start > 0 && ROW.test(done[start - 1] ?? '')) start--
  const rows = done.slice(start)
  const headed = rows.length >= 2 && DELIMITER.test(rows[1] ?? '')
  if (rows.length > 0 && !headed) return lines.slice(0, start).join('\n')
  if (rows.length === 0 && ROW.test(lines.at(-1) ?? '')) return done.join('\n')
  return text.replace(HALF_TAG, '')
}

const EMPTY_TASK = /\n\s*[-*+] \[[ xX]?\]?\s*$/
const PICTURE = /!(\[[^\]\n]*(\](\([^)\n]*)?)?)?$/
const LINK = /\[([^\]\n]*)(\](\([^)\n]*)?)?$/

export function closed(text: string): string {
  const ready = settled(text)
  if ((ready.match(/^\s{0,3}(```|~~~)/gm)?.length ?? 0) % 2) return ready.replace(/\n?`{1,2}$/, '')
  const lines = ready.replace(EMPTY_TASK, '').split('\n')
  const last = (lines.pop() ?? '').replace(PICTURE, (cut) => cut === '!' ? cut : '').replace(LINK, '$1').replace(HALF_TAG, '').replace(/^\s{0,3}(`{1,3}|~{1,3}|#{1,6}|-{1,2})$/, '').replace(/(^|\s)(\*{1,2}|~{1,2}|`)$/, '$1')
  const mark = ending(last)
  return [...lines, mark ? last.trimEnd() + mark : last].join('\n')
}

function ending(line: string): string {
  if ((line.match(/`/g)?.length ?? 0) % 2) return '`'
  const text = line.replace(/`[^`]*`/g, '').replace(/(^|\s)\*(?=\s)/g, '$1')
  if ((text.match(/\*\*/g)?.length ?? 0) % 2) return text.endsWith('*') && !text.endsWith('**') ? '*' : '**'
  if ((text.match(/~~/g)?.length ?? 0) % 2) return text.endsWith('~') && !text.endsWith('~~') ? '~' : '~~'
  return (text.replace(/\*\*/g, '').match(/\*/g)?.length ?? 0) % 2 ? '*' : ''
}
