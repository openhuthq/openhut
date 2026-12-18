export const markPixels = [[28, 8], [20, 16], [28, 16], [36, 16], [12, 24], [20, 24], [28, 24], [36, 24], [44, 24], [4, 32], [12, 32], [20, 32], [28, 32], [36, 32], [44, 32], [52, 32], [12, 40], [20, 40], [36, 40], [44, 40], [12, 48], [20, 48], [36, 48], [44, 48]] as const

export const navy = '#1e3a8a'
const indigo = '#4338ca'
export const markBox = '0 0 64 64'
const pixels = markPixels.map(([x, y]) => `M${x} ${y}h8v8h-8z`)
export const markIcon = { vb: markBox, hex: indigo, path: pixels.join('') }

export function markSvg(color = indigo, roof = color) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${markBox}" shape-rendering="crispEdges"><path fill="${roof}" d="${pixels[0]}"/><path fill="${color}" d="${pixels.slice(1).join('')}"/></svg>`
}
