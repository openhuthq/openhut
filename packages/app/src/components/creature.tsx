import { FULL_VIEW, SWATCHES, bgColor, faceArt, randomLook, type Look } from '@/lib/face'
import { cn } from '@/lib/utils'

export function Creature({ look, id = '', about = '', size, label, tile, snug, className }: { look?: Look; id?: string; about?: string; size: number; label?: string; tile?: boolean; snug?: boolean; className?: string }) {
  const accessible = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true }
  return <svg data-slot="creature" className={cn('block shrink-0', className)} width={size} height={size} viewBox={FULL_VIEW} ref={snug ? snugRef : centerArt} {...accessible} dangerouslySetInnerHTML={{ __html: faceArt({ look: look ?? randomLook({ seed: id, about }), tile }) }} />
}

const snugRef = (svg: SVGSVGElement | null) => snugArt(svg, 10)

function snugArt(svg: SVGSVGElement | null, tries: number) {
  if (!svg) return
  svg.setAttribute('viewBox', FULL_VIEW)
  const art = svg.getBBox()
  if (art.height === 0) {
    if (tries > 0) requestAnimationFrame(() => snugArt(svg.isConnected ? svg : null, tries - 1))
    return
  }
  const side = Math.max(54, art.width + 2, art.height + 2)
  svg.setAttribute('viewBox', `${art.x + art.width / 2 - side / 2} ${art.y + art.height / 2 - side / 2} ${side} ${side}`)
}

function centerArt(svg: SVGSVGElement | null) {
  if (!svg) return
  svg.setAttribute('viewBox', FULL_VIEW)
  const art = svg.getBBox()
  if (art.height > 0) svg.setAttribute('viewBox', `4 ${art.y + art.height / 2 - 50} 100 100`)
}

export async function avatarPng(look: Look, size = 1024, bare = false, snug = false): Promise<string> {
  const ground = bare ? '' : `<rect x="-6" y="-2" width="120" height="120" fill="${bgColor(look.bg) ?? bgColor(SWATCHES[look.body].id)}"/>`
  const image = new Image()
  image.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="${snug ? snugView(look) : '-6 -2 120 120'}">${ground}${faceArt({ look })}</svg>`)}`
  await image.decode()
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size })
  canvas.getContext('2d')?.drawImage(image, 0, 0, size, size)
  return canvas.toDataURL('image/png').split(',')[1]
}

function snugView(look: Look): string {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('style', 'position:absolute;visibility:hidden')
  svg.innerHTML = faceArt({ look })
  document.body.append(svg)
  snugArt(svg, 0)
  const view = svg.getAttribute('viewBox') ?? '-6 -2 120 120'
  svg.remove()
  return view
}
