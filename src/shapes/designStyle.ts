export type DesignPaint = { fill: string | null; fillOpacity: number }
export type DesignBorder = { stroke: string | null; strokeWidth: number }
export type DesignBox = { w: number; h: number } & DesignPaint & DesignBorder
export type DesignRectProps = DesignBox & { radius: number }
export type DesignFrameProps = DesignPaint & { radius: number }

export const defaultPaint = { fill: '#D9D9D9', fillOpacity: 1, stroke: null, strokeWidth: 1 }
export const defaultFramePaint = { fill: '#FFFFFF', fillOpacity: 1, radius: 0 }

export function normalizeHex(value: string) {
  const hex = value.trim().replace(/^#/, '')
  if (/^[0-9a-f]{3}$/i.test(hex)) return '#' + [...hex.toUpperCase()].map((digit) => digit.repeat(2)).join('')
  if (/^[0-9a-f]{6}$/i.test(hex)) return '#' + hex.toUpperCase()
}
