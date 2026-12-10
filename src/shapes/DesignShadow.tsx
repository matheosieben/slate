import type { ReactNode } from 'react'
import type { TLShape } from 'tldraw'

export const designShadowCss = 'drop-shadow(0 4px 6px #00000040)'

export function designShadow(shape: TLShape, child: ReactNode) {
  if (shape.meta.dropShadow !== true) return child
  const filter = `slate-shadow-${shape.id.replace(/[^\w-]/g, '-')}`
  return <>
    <defs>
      <filter id={filter} x="-100%" y="-100%" width="300%" height="300%">
        <feDropShadow dx={0} dy={4} stdDeviation={6} floodOpacity={0.25} />
      </filter>
    </defs>
    <g filter={`url(#${filter})`}>{child}</g>
  </>
}
