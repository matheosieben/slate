import { useRef } from 'react'
import { isEqual, useValue } from 'tldraw'

/**
 * `useValue` for derived objects and arrays: keeps the previous result while it is structurally
 * equal, so a component does not re-render each frame just because its query built a new array
 * (e.g. while any shape on the board is dragged).
 */
export function useStableValue<T>(name: string, fn: () => T, deps: unknown[]): T {
  const previous = useRef<{ value: T } | null>(null)
  return useValue(name, () => {
    const value = fn()
    if (previous.current && isEqual(previous.current.value, value)) return previous.current.value
    previous.current = { value }
    return value
  }, deps)
}
