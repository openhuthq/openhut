import { PhoneNav } from '@/components/phone-nav'
import { Component, lazy, Suspense, useState, type ComponentType, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { InWindow } from '@/components/window'
import { cn } from '@/lib/utils'
import { navigate } from '@/lib/router'

type Props = { children: ReactNode; page?: boolean; onRetry?: () => void; onBack?: () => void }

const leave = () => history.length > 1 ? history.back() : navigate('/')

export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  static contextType = InWindow
  declare context: string
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  retry = () => {
    this.props.onRetry?.()
    this.setState({ failed: false })
  }

  render() {
    if (!this.state.failed) return this.props.children
    return <div role="alert" data-error className={cn('flex min-h-0 flex-1 flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-ink in-[[role=dialog]]:pt-0 in-[[data-slide]]:pt-0', this.props.page && 'phone:fixed phone:inset-0 phone:z-10 phone:bg-canvas phone:pl-[env(safe-area-inset-left)] phone:pr-[env(safe-area-inset-right)]')}>
      {(this.props.page || this.props.onBack) && <div className="hidden px-4 phone:block"><PhoneNav back label={this.context && this.context !== 'Back' ? `Back to ${this.context}` : 'Back'} onClick={this.props.onBack ?? leave} /></div>}
      <div className="m-auto flex max-w-[320px] flex-col items-center gap-3 p-6 text-center">
        <p className="m-0 text-base/[21px] text-body">This part didn’t load.</p>
        <Button variant="secondary" onClick={this.retry}>Try again</Button>
      </div>
    </div>
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export function lazyRetry<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  const attempt = () => load().catch(() => wait(400).then(load)).then((component) => ({ default: component }))
  let Lazy = lazy(attempt)
  return function Loaded(props: P) {
    const [, setTries] = useState(0)
    const onBack = (props as { onClose?: () => void }).onClose
    return <ErrorBoundary onBack={onBack} onRetry={() => { Lazy = lazy(attempt); setTries((tries) => tries + 1) }}><Lazy {...props} /></ErrorBoundary>
  }
}

const PRELOAD_MS = 1500
const preloads: (() => Promise<unknown>)[] = []
if (typeof window !== 'undefined') setTimeout(() => { for (const load of preloads) void load().catch(() => undefined) }, PRELOAD_MS)

export function TabFallback({ title }: { title: string }) {
  return <section aria-label={title} className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas">
    <header className="hidden h-13 shrink-0 items-center px-4 phone:flex">
      <h1 className="m-0 text-[20px]/[26px] font-semibold tracking-[-.02em] text-ink">{title}</h1>
    </header>
  </section>
}

export function lazyView<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  preloads.push(load)
  const Loaded = lazyRetry(load)
  return function View(props: P) {
    return <Suspense fallback={null}><Loaded {...props} /></Suspense>
  }
}

export function lazyTab<P extends object>({ load, title }: { load: () => Promise<ComponentType<P>>; title: string }): ComponentType<P> {
  preloads.push(load)
  const Loaded = lazyRetry(load)
  return function View(props: P) {
    return <Suspense fallback={<TabFallback title={title} />}><Loaded {...props} /></Suspense>
  }
}
