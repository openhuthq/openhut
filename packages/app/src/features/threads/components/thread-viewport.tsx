import { Component, createRef, type ReactNode, type RefObject } from 'react'
import { botAnchor } from '../bot-viewport'

type ViewportProps = { card?: RefObject<HTMLDivElement | null>; pressed?: RefObject<HTMLButtonElement | null>; ids: string[]; children: ReactNode }

// React calls this before changing the DOM, while the actual scrolled rows,
// focus and pointer target still exist. Never adjust the enclosing chat.
export class ThreadViewport extends Component<ViewportProps> {
  private start = createRef<HTMLDivElement>()

  private container() {
    return this.props.card?.current ?? this.start.current?.parentElement
  }

  getSnapshotBeforeUpdate(previous: ViewportProps) {
    const card = this.container()
    if (!card) return null
    const next = new Set(this.props.ids)
    // In the full list only intervene on removal, never on a user fold.
    if (!this.props.card && !previous.ids.some(id => !next.has(id))) return null
    const nodes = [...card.querySelectorAll<HTMLElement>('[data-thread-id]')]
    const active = document.activeElement
    const focused = card.contains(active) && (active?.closest('[data-bot-row]')?.getAttribute('data-bot-row') || active?.closest('[data-thread-id]')?.getAttribute('data-thread-id'))
    const preferred = this.props.pressed?.current?.closest('[data-bot-row]')?.getAttribute('data-bot-row') || focused || undefined
    const top = card.getBoundingClientRect().top
    const rows = nodes.map(node => {
      const rect = node.getBoundingClientRect()
      return { id: node.dataset.threadId!, top: rect.top - top, height: rect.height }
    })
    return { focused, anchor: botAnchor(rows, next, card.clientHeight, preferred) }
  }

  componentDidUpdate(_prev: ViewportProps, _state: unknown, snapshot: ReturnType<ThreadViewport['getSnapshotBeforeUpdate']>) {
    const card = this.container()
    if (!card || !snapshot) return
    const { anchor, focused } = snapshot
    const rows = [...card.querySelectorAll<HTMLElement>('[data-thread-id]')]
    const next = rows.find(row => row.dataset.threadId === anchor?.id)
    const spacer = card.querySelector<HTMLElement>('[data-bot-spacer]')
    const tail = card.querySelector<HTMLElement>('[data-bot-tail]')
    if (spacer) spacer.style.height = ''
    if (tail) tail.style.height = ''
    if (next && anchor) {
      const offset = card.scrollTop + next.getBoundingClientRect().top - card.getBoundingClientRect().top - anchor.top
      // At either scroll limit the browser would clamp scrollTop and move
      // the anchor. Reserve only the missing distance until the next update.
      if (spacer && offset < 0) spacer.style.height = Math.min(-offset, card.clientHeight) + 'px'
      // scrollHeight is never smaller than clientHeight. Use the actual
      // content end to retain even a partly clipped sole survivor.
      const end = tail ? tail.getBoundingClientRect().top - card.getBoundingClientRect().top + card.scrollTop + (this.props.card ? 5 : 0) : card.scrollHeight
      const excess = offset > 0 ? offset + card.clientHeight - end : 0
      if (tail && excess > 0) tail.style.height = Math.min(excess, card.clientHeight) + 'px'
      card.scrollTop = Math.max(0, offset)
    }
    if (focused && document.activeElement === document.body) {
      const bounds = card.getBoundingClientRect()
      const target = [rows.find(row => row.dataset.threadId === focused), next, ...rows, card.querySelector<HTMLElement>('[data-retry]')]
        .find(node => {
          if (!node || node.closest('[inert], :disabled')) return false
          const rect = node.getBoundingClientRect()
          return rect.bottom > bounds.top && rect.top < bounds.bottom
        })
      target?.focus({ preventScroll: true })
    }
  }

  render() {
    return <><div ref={this.start} className="shrink-0" data-bot-spacer aria-hidden />{this.props.children}<div className="shrink-0" data-bot-tail aria-hidden /></>
  }
}
