type Point = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>

// A slow pan can send pointer moves well before the first touchmove reaches
// the menu's long-press timer. Remember the excursion even if the finger returns.
export function menuPress() {
  let start: Point | undefined
  let dragged = false

  function move(event: Point) {
    if (!start || event.pointerId !== start.pointerId) return
    if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) >= 6) dragged = true
  }

  return {
    dragged: () => dragged,
    handlers: {
      onPointerDownCapture({ pointerType, pointerId, clientX, clientY, isPrimary }: Point & Pick<PointerEvent, 'pointerType' | 'isPrimary'>) {
        dragged = pointerType === 'touch' && !isPrimary
        start = pointerType === 'touch' && isPrimary ? { pointerId, clientX, clientY } : undefined
      },
      onPointerMoveCapture: move,
      onPointerUpCapture(event: Point) {
        move(event)
        start = undefined
      },
      onPointerCancelCapture(event: Point) {
        if (start?.pointerId === event.pointerId) dragged = true
        start = undefined
      },
      onKeyDownCapture() { dragged = false },
      onClickCapture(event: Pick<MouseEvent, 'detail' | 'preventDefault'>) {
        if (dragged && event.detail > 0) event.preventDefault()
      },
    },
  }
}
