const MIN_COLUMN = 80
const DATE = /\d[-/.]\d+[-/.]\d|\d.*\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b.*\d/i

export const SHORT = 24

export const staysWhole = (text: string): boolean => text.length <= SHORT && (DATE.test(text) || /^\S*\d\S*( \p{L}{1,3})?$/u.test(text))

export const wholeColumn = (cells: string[]): boolean => cells.some(staysWhole) && cells.every((text) => text.length <= SHORT)

const MAX_COLUMN = 240

// A table that has to scroll anyway keeps its columns as wide as their words. Squeezed ones out of view would only make its rows tall.
export function fitColumns({ natural = [], ...given }: { widths: number[]; natural?: number[]; whole?: boolean[]; words?: number[]; room: number }): number[] {
  const widths = squeezed(given)
  return widths.reduce((sum, width) => sum + width, 0) > given.room + 1 ? widths.map((width, index) => Math.max(width, Math.min(natural[index] ?? 0, MAX_COLUMN))) : widths
}

function squeezed({ widths, whole = [], words = [], room }: { widths: number[]; whole?: boolean[]; words?: number[]; room: number }): number[] {
  const shared = widths.filter((_, index) => !whole[index]).sort((a, b) => a - b)
  let left = widths.reduce((rest, width, index) => whole[index] ? rest - width : rest, room)
  let level = Infinity
  for (const [index, width] of shared.entries()) {
    const share = left / (shared.length - index)
    if (width > share) { level = Math.max(share, MIN_COLUMN); break }
    left -= width
  }
  const cut = widths.map((width, index) => !whole[index] && Math.min(width, level) < Math.min(width, words[index] ?? 0))
  if (cut.includes(true)) return squeezed({ widths: widths.map((width, index) => cut[index] ? words[index]! : width), whole: cut.map((each, index) => each || whole[index] === true), words, room })
  return widths.map((width, index) => whole[index] ? width : Math.min(width, level))
}
