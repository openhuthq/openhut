export function fitColumns({ widths, room }: { widths: number[]; room: number }): number[] {
  const sorted = [...widths].sort((a, b) => a - b)
  let left = room
  let level = Infinity
  for (const [index, width] of sorted.entries()) {
    const share = left / (sorted.length - index)
    if (width > share) { level = share; break }
    left -= width
  }
  return widths.map((width) => Math.min(width, level))
}
