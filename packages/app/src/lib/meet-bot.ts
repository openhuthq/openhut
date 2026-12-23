import { flushSync } from 'react-dom'
import { reducedMotion } from '@/lib/motion'

const NAME = 'first-bot'
const WAIT_MS = 800
const LOOK_EVERY_MS = 16

export function meetBot({ from, open }: { from: HTMLElement | null; open: () => void }): void {
  if (!from || reducedMotion() || !document.startViewTransition) return open()
  from.style.viewTransitionName = NAME
  let greeting: HTMLElement | null = null
  const transition = document.startViewTransition(async () => {
    flushSync(open)
    greeting = await greetingFace(Date.now() + WAIT_MS)
    if (greeting) greeting.style.viewTransitionName = NAME
  })
  const settle = () => greeting?.style.removeProperty('view-transition-name')
  transition.finished.then(settle, settle)
}

async function greetingFace(until: number): Promise<HTMLElement | null> {
  const face = document.querySelector<HTMLElement>('[data-greeting]')
  if (face || Date.now() > until) return face
  await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS))
  return greetingFace(until)
}
