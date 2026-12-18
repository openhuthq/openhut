import type { IconSvgElement } from '@hugeicons/react'

// Every icon in the app and on the site is a HugeIcon drawn at this one stroke.
export const ICON_STROKE = 2.4

// A HugeIcon as an SVG string, for pages rendered without React (the site).
export function iconSvg(icon: IconSvgElement, size: number) {
  const parts = icon.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).filter(([key]) => key !== 'key').map(([key, value]) => `${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${key === 'strokeWidth' ? ICON_STROKE : value}"`).join(' ')}/>`)
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">${parts.join('')}</svg>`
}
