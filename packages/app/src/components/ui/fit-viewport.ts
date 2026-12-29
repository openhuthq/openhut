// A full-screen embedded viewer already fills the layout viewport. Size it to
// the visible part directly, without also reserving --kb inside that height.
export function fitViewport(element: HTMLElement, viewport: VisualViewport) {
  let frame: number | undefined
  const update = () => {
    frame = undefined
    // Zoom changes the number of CSS pixels visible, even without a keyboard.
    // Leave zoom panning to the browser. At normal scale follow keyboard pans.
    const height = Math.round(viewport.height * viewport.scale)
    if (height <= 0) return
    const covered = Math.max(0, document.documentElement.clientHeight - height)
    const top = viewport.scale === 1 ? Math.min(covered, Math.max(0, viewport.offsetTop)) : 0
    element.toggleAttribute('data-keyboard', covered > 0)
    element.style.height = covered ? `${height}px` : ''
    element.style.top = top ? `${top}px` : ''
  }
  const schedule = () => {
    if (frame === undefined) frame = requestAnimationFrame(update)
  }
  update()
  viewport.addEventListener('resize', schedule)
  viewport.addEventListener('scroll', schedule)
  window.addEventListener('resize', schedule)
  return () => {
    if (frame !== undefined) cancelAnimationFrame(frame)
    viewport.removeEventListener('resize', schedule)
    viewport.removeEventListener('scroll', schedule)
    window.removeEventListener('resize', schedule)
    element.style.removeProperty('height')
    element.style.removeProperty('top')
    element.removeAttribute('data-keyboard')
  }
}
