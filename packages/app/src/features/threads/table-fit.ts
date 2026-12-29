const MIN_COLUMN = 80
const DATE = /\d[-/.]\d+[-/.]\d|\d.*\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b.*\d/i

export const SHORT = 24

export const staysWhole = (text: string): boolean => text.length <= SHORT && (DATE.test(text) || /^\S*\d\S*( \p{L}{1,3})?$/u.test(text))

export const wholeColumn = (cells: string[]): boolean => cells.some(staysWhole) && cells.every((text) => text.length <= SHORT)

export function fitColumns({ widths, whole = [], words = [], room }: { widths: number[]; whole?: boolean[]; words?: number[]; room: number }): number[] {
  const shared = widths.filter((_, index) => !whole[index]).sort((a, b) => a - b)
  let left = widths.reduce((rest, width, index) => whole[index] ? rest - width : rest, room)
  let level = Infinity
  for (const [index, width] of shared.entries()) {
    const share = left / (shared.length - index)
    if (width > share) { level = Math.max(share, MIN_COLUMN); break }
    left -= width
  }
  const cut = widths.map((width, index) => !whole[index] && Math.min(width, level) < Math.min(width, words[index] ?? 0))
  if (cut.includes(true)) return fitColumns({ widths: widths.map((width, index) => cut[index] ? words[index]! : width), whole: cut.map((each, index) => each || whole[index] === true), words, room })
  return widths.map((width, index) => whole[index] ? width : Math.min(width, level))
}
