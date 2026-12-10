import {
  BaseBoxShapeTool, BaseBoxShapeUtil, Ellipse2d, Rectangle2d, SVGContainer, T, resizeBox,
  type TLResizeInfo, type TLShape,
} from 'tldraw'
import { designShadow } from './DesignShadow'
import { defaultPaint, normalizeHex, type DesignBox, type DesignRectProps } from './designStyle'

declare module '@tldraw/tlschema' {
  interface TLGlobalShapePropsMap {
    'design-rect': DesignRectProps
    'design-ellipse': DesignBox
  }
}

export const paintProps = {
  fill: T.string.nullable().refine((value) => {
    if (value !== null && !normalizeHex(value)) throw new Error('Expected a hex color')
    return value
  }),
  fillOpacity: T.number.refine((value) => {
    if (value < 0 || value > 1) throw new Error('Expected an opacity from 0 to 1')
    return value
  }),
}

const boxProps = {
  w: T.positiveNumber, h: T.positiveNumber, ...paintProps,
  stroke: paintProps.fill, strokeWidth: T.positiveNumber,
}

export const designRadius = (props: { w: number; h: number; radius: number }) =>
  Math.max(0, Math.min(props.radius, props.w / 2, props.h / 2))

function shapeSvg({ w, h, fill, fillOpacity, stroke, strokeWidth }: DesignBox, radius?: number) {
  const size = Math.min(strokeWidth, Math.min(w, h) / 2)
  const inset = size / 2
  const paint = { fill: fill ?? 'none', fillOpacity }
  const outline = { fill: 'none', stroke: stroke ?? 'none', strokeWidth: size }
  return radius === undefined ? <>
    <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} {...paint} />
    {stroke && size > 0 && <ellipse cx={w / 2} cy={h / 2} rx={w / 2 - inset} ry={h / 2 - inset} {...outline} />}
  </> : <>
    <rect width={w} height={h} rx={radius} {...paint} />
    {stroke && size > 0 && <rect x={inset} y={inset} width={w - size} height={h - size}
      rx={Math.max(radius - inset, 0)} {...outline} />}
  </>
}

abstract class DesignShapeUtil<Shape extends TLShape<'design-rect' | 'design-ellipse'>> extends BaseBoxShapeUtil<Shape> {
  override isAspectRatioLocked(shape: Shape) { return shape.meta.aspectLocked === true }
  override onResize(shape: Shape, info: TLResizeInfo<Shape>) { return resizeBox(shape, info) }

  component(shape: Shape) {
    return <SVGContainer style={{ overflow: 'visible' }}>{this.toSvg(shape)}</SVGContainer>
  }

  override toSvg(shape: Shape) {
    const props = shape.props
    return <>{designShadow(shape, shapeSvg(props, 'radius' in props ? designRadius(props) : undefined))}</>
  }

  getIndicatorPath({ props }: Shape) {
    const path = new Path2D()
    if ('radius' in props) path.roundRect(0, 0, props.w, props.h, designRadius(props))
    else path.ellipse(props.w / 2, props.h / 2, props.w / 2, props.h / 2, 0, 0, Math.PI * 2)
    return path
  }
}

export class DesignRectUtil extends DesignShapeUtil<TLShape<'design-rect'>> {
  static override type = 'design-rect' as const
  static override props = { ...boxProps, radius: T.positiveNumber }
  getDefaultProps() { return { w: 100, h: 100, ...defaultPaint, radius: 0 } }

  override getGeometry({ props }: TLShape<'design-rect'>) {
    return new Rectangle2d({ width: props.w, height: props.h, isFilled: !!props.fill })
  }
}

export class DesignEllipseUtil extends DesignShapeUtil<TLShape<'design-ellipse'>> {
  static override type = 'design-ellipse' as const
  static override props = boxProps
  getDefaultProps() { return { w: 100, h: 100, ...defaultPaint } }

  override getGeometry({ props }: TLShape<'design-ellipse'>) {
    return new Ellipse2d({ width: props.w, height: props.h, isFilled: !!props.fill })
  }
}

export class DesignRectTool extends BaseBoxShapeTool {
  static override id = 'design-rect'
  override shapeType = 'design-rect' as const
}

export class DesignEllipseTool extends BaseBoxShapeTool {
  static override id = 'design-ellipse'
  override shapeType = 'design-ellipse' as const
}
