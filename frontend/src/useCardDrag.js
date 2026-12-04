import { useEffect, useRef, useState } from 'react'

// A press that moves less than this is a click.
const DRAG_DISTANCE_PX = 8

// Drags a hand card with Pointer Events (08 §8.6 Playing a card). The browser's
// own drag and drop is not used: it does not start on a button in every browser
// and not at all on touch screens.
// onDrop gets the card's index and the target of the pile it was released on;
// onMiss is called when the card was not released on a pile.
export default function useCardDrag({ onStart, onDrop, onMiss }) {
  const [drag, setDrag] = useState(null)
  const listeners = useRef(null)

  function cancel() {
    listeners.current?.abort()
    setDrag(null)
  }

  useEffect(() => () => listeners.current?.abort(), [])

  function press(index, event) {
    if (event.button !== 0 || !event.isPrimary) return
    const { pointerId, clientX, clientY } = event
    // A finger is captured by the card; release it to find the pile under it.
    if (event.target.hasPointerCapture?.(pointerId)) event.target.releasePointerCapture(pointerId)
    listeners.current?.abort()
    listeners.current = new AbortController()
    const { signal } = listeners.current
    let dragging = false

    function listen(type, handler) {
      window.addEventListener(type, (e) => e.pointerId === pointerId && handler(e), { signal })
    }
    listen('pointermove', (move) => {
      const x = move.clientX - clientX
      const y = move.clientY - clientY
      if (!dragging && Math.hypot(x, y) < DRAG_DISTANCE_PX) return
      if (!dragging) onStart(index)
      dragging = true
      setDrag({ index, x, y })
    })
    listen('pointerup', (up) => {
      cancel()
      const target = up.target.closest?.('.pile')?.dataset.target
      if (!dragging) return
      if (target) onDrop(index, target)
      else onMiss()
    })
    listen('pointercancel', () => {
      cancel()
      if (dragging) onMiss()
    })
  }

  return { drag, press, cancel }
}
