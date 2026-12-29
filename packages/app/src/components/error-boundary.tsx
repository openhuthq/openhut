import { PhoneNav } from '@/components/phone-nav'
import { Component, lazy, Suspense, useState, type ComponentType, type ReactNode } from 'react'
import { Failed } from '@/components/error-note'
import { InWindow } from '@/components/window'
import { cn } from '@/lib/utils'
import { navigate } from '@/lib/router'

type Props = { children: ReactNode; page?: boolean; fallback?: ReactNode; onRetry?: () => void; onBack?: () => void }

// How long after Try again a second failure still counts as the same one.
const SAME_MS = 10_000

const leave = () => history.length > 1 ? history.back() : navigate('/')

export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  static contextType = InWindow
  declare context: string
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  pressedAt = -Infinity

  // Trying again in place didn't help, so the page itself is stale: an update replaced this part, or its state is broken.
  componentDidCatch() {
    if (performance.now() - this.pressedAt < SAME_MS && navigator.onLine) location.reload()
  }

  retry = () => {
    this.pressedAt = performance.now()
    this.props.onRetry?.()
    this.setState({ failed: false })
  }

  render() {
    if (!this.state.failed) return this.props.children
    if (this.props.fallback !== undefined) return this.props.fallback
    return <div className={cn('flex min-h-0 flex-1 flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-ink in-[[role=dialog]]:pt-0 in-[[data-slide]]:pt-0', this.props.page && 'phone:fixed phone:inset-0 phone:z-10 phone:bg-canvas phone:pl-[env(safe-area-inset-left)] phone:pr-[env(safe-area-inset-right)]')}>
      {(this.props.page || this.props.onBack) && <div className="hidden px-4 phone:block"><PhoneNav back label={this.context && this.context !== 'Back' ? `Back to ${this.context}` : 'Back'} onClick={this.props.onBack ?? leave} /></div>}
      <Failed className="m-auto" line="This part didn’t load." onRetry={this.retry} />
    </div>
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export function lazyRetry<P extends object>(load: () => Promise<ComponentType<P>>, fallback?: ReactNode): ComponentType<P> {
  let here: ComponentType<P> | undefined
  const attempt = () => load().catch(() => wait(400).then(load)).then((component) => ({ default: here = component }))
  let Lazy = lazy(attempt)
  preloads.push(attempt)
  return function Loaded(props: P) {
    const [, setTries] = useState(0)
    // React shows a screen that waited no sooner than 300 ms after the last one, even when its code is here. So one that is here never waits.
    const [Here] = useState(() => here)
    const onBack = (props as { onClose?: () => void }).onClose
    return <ErrorBoundary fallback={fallback} onBack={onBack} onRetry={() => { Lazy = lazy(attempt); setTries((tries) => tries + 1) }}>{Here ? <Here {...props} /> : <Lazy {...props} />}</ErrorBoundary>
  }
}

const PRELOAD_MS = 1500
const preloads: (() => Promise<unknown>)[] = []
if (typeof window !== 'undefined') setTimeout(() => { for (const load of preloads) void load().catch(() => undefined) }, PRELOAD_MS)

function TabFallback({ title }: { title: string }) {
  return <section aria-label={title} className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas">
    <header className="mb-2 hidden h-11 shrink-0 items-center px-4 phone:flex">
      <h1 className="m-0 flex-1 text-center text-base font-semibold text-ink">{title}</h1>
    </header>
  </section>
}

export function lazyView<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  const Loaded = lazyRetry(load)
  return function View(props: P) {
    return <Suspense fallback={null}><Loaded {...props} /></Suspense>
  }
}

export function lazyTab<P extends object>({ load, title }: { load: () => Promise<ComponentType<P>>; title: string }): ComponentType<P> {
  const Loaded = lazyRetry(load)
  return function View(props: P) {
    return <Suspense fallback={<TabFallback title={title} />}><Loaded {...props} /></Suspense>
  }
}
