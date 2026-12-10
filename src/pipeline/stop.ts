import type { Editor } from 'tldraw'

/** Spread on interactive elements inside a card so tldraw neither selects nor drags the card. */
export function useStop(editor: Editor) {
  return {
    onPointerDown: editor.markEventAsHandled, onPointerUp: editor.markEventAsHandled,
    onDoubleClick: editor.markEventAsHandled,
  }
}

/**
 * Lets a scrollable element inside a canvas card handle wheel scrolling itself instead of
 * bubbling up to tldraw's canvas pan handler (pinch / Ctrl+wheel zoom still passes through).
 * Uses a native listener because tldraw attaches its wheel handler inside the React root.
 */
export function bindScrollWheel(element: HTMLElement | null) {
  if (!element) return
  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey || element.scrollHeight <= element.clientHeight + 1) return
    event.stopPropagation()
  }
  element.addEventListener('wheel', onWheel, { passive: true })
  return () => element.removeEventListener('wheel', onWheel)
}
