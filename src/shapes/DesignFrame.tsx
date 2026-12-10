import type { CSSProperties } from 'react'
import {
  FrameShapeUtil, T, Vec, createShapePropsMigrationIds, createShapePropsMigrationSequence,
  frameShapeMigrations, frameShapeProps, type TLFrameShape,
} from 'tldraw'
import { designShadow, designShadowCss } from './DesignShadow'
import { designRadius, paintProps } from './DesignShapes'
import { defaultFramePaint, type DesignFrameProps } from './designStyle'

const versions = createShapePropsMigrationIds('frame', { AddDesignPaint: 2 })

export function frameDesign(shape: TLFrameShape): TLFrameShape['props'] & DesignFrameProps {
  return { ...defaultFramePaint, ...shape.props }
}

export class DesignFrameUtil extends FrameShapeUtil {
  static override props = { ...frameShapeProps, ...paintProps, radius: T.positiveNumber }

  static override migrations = createShapePropsMigrationSequence({
    sequence: [
      ...frameShapeMigrations.sequence,
      {
        id: versions.AddDesignPaint,
        up: (props) => Object.assign(props, defaultFramePaint),
        down: (props) => {
          delete props.fill
          delete props.fillOpacity
          delete props.radius
        },
      },
    ],
  })

  override getDefaultProps() {
    return { ...super.getDefaultProps(), w: 100, h: 100, name: 'Rahmen', ...defaultFramePaint }
  }

  override isAspectRatioLocked(shape: TLFrameShape) { return shape.meta.aspectLocked === true }

  override component(shape: TLFrameShape) {
    const props = frameDesign(shape)
    const area = shape.meta.area === true
    const style = {
      // A Bereich without its own fill gets a theme-aware tint instead of none.
      '--slate-frame-fill': props.fill ?? (area ? 'var(--slate-area-fill)' : 'none'),
      '--slate-frame-opacity': props.fillOpacity,
      '--slate-frame-w': `${props.w}px`,
      '--slate-frame-h': `${props.h}px`,
      '--slate-frame-filter': shape.meta.dropShadow === true ? designShadowCss : 'none',
      '--slate-frame-radius': `${designRadius(props)}px`,
    } as CSSProperties
    return <div className={area ? 'slate-frame slate-area' : 'slate-frame'} style={style}>{super.component(shape)}</div>
  }

  override getIndicatorPath(shape: TLFrameShape) {
    const props = frameDesign(shape)
    const path = new Path2D()
    path.roundRect(0, 0, props.w, props.h, designRadius(props))
    return path
  }

  override getClipPath(shape: TLFrameShape) {
    const props = frameDesign(shape)
    const radius = designRadius(props)
    if (!radius) return super.getClipPath(shape)
    return [
      { x: props.w - radius, y: radius }, { x: props.w - radius, y: props.h - radius },
      { x: radius, y: props.h - radius }, { x: radius, y: radius },
    ].flatMap(({ x, y }, corner) => Array.from({ length: 9 }, (_, step) => {
      const angle = (corner - 1 + step / 8) * Math.PI / 2
      return new Vec(x + radius * Math.cos(angle), y + radius * Math.sin(angle))
    }))
  }

  override shouldClipChild() { return true }

  override toSvg(shape: TLFrameShape) {
    const props = frameDesign(shape)
    return <>{designShadow(shape, <rect width={props.w} height={props.h} rx={designRadius(props)}
      fill={props.fill ?? 'none'} fillOpacity={props.fillOpacity} />)}</>
  }
}
