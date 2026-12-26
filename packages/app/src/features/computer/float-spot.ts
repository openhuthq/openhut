export type Spot = { right: number; bottom: number }

export function floatSpot({ from, by, space }: { from: Spot; by: { x: number; y: number }; space: { width: number; height: number } }): Spot {
  return {
    right: Math.max(0, Math.min(from.right - by.x, space.width)),
    bottom: Math.max(0, Math.min(from.bottom - by.y, space.height)),
  }
}
