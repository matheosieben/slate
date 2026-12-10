import { Box, useEditor, type Editor, type TLShape, type TLShapePartial } from 'tldraw'
import { frameDesign } from '../shapes/DesignFrame'
import { Icon, IconButton, type IconName } from './Icon'
import { NumberField, Section, sharedValue } from './Fields'

const alignments = [
  ['left', 'Links ausrichten', 'alignLeft'], ['center-horizontal', 'Horizontal zentrieren', 'alignCenter'],
  ['right', 'Rechts ausrichten', 'alignRight'], ['top', 'Oben ausrichten', 'alignTop'],
  ['center-vertical', 'Vertikal zentrieren', 'alignMiddle'], ['bottom', 'Unten ausrichten', 'alignBottom'],
] as const satisfies readonly (readonly [string, string, IconName])[]

type Alignment = typeof alignments[number][0]

function alignToParent(editor: Editor, shape: TLShape, alignment: Alignment) {
  const parent = editor.getShape(shape.parentId)
  if (parent?.type !== 'frame') return
  const transform = editor.getShapeLocalTransform(shape)
  const bounds = Box.FromPoints(editor.getShapeGeometry(shape).bounds.corners.map((point) => transform.applyToPoint(point)))
  const { w, h } = parent.props
  const offset = {
    left: { x: -bounds.minX, y: 0 },
    'center-horizontal': { x: w / 2 - bounds.midX, y: 0 },
    right: { x: w - bounds.maxX, y: 0 },
    top: { x: 0, y: -bounds.minY },
    'center-vertical': { x: 0, y: h / 2 - bounds.midY },
    bottom: { x: 0, y: h - bounds.maxY },
  }[alignment]
  editor.updateShape({ id: shape.id, type: shape.type, x: shape.x + offset.x, y: shape.y + offset.y })
}

export function InspectorGeometry({ shapes, locked }: { shapes: TLShape[]; locked: boolean }) {
  const editor = useEditor()
  const resizable = shapes.filter((shape) => editor.getShapeUtil(shape).canResize(shape))
  const supportsAspect = resizable.length === shapes.length
  const aspect = shapes.every((shape) => shape.meta.aspectLocked === true || editor.getShapeUtil(shape).isAspectRatioLocked(shape))
  const alignable = shapes.length > 1 || editor.getShape(shapes[0].parentId)?.type === 'frame'
  const radii = shapes.flatMap((shape) => shape.type === 'frame' ? [frameDesign(shape).radius]
    : shape.type === 'design-rect' ? [shape.props.radius] : [])
  const dimensions = shapes.map((shape) => editor.getShapeGeometry(shape).bounds)

  function updateCoordinate(key: 'x' | 'y' | 'rotation' | 'opacity', value: number) {
    editor.markHistoryStoppingPoint('Ebeneneigenschaft ändern')
    editor.updateShapes(shapes.map(({ id, type }) => ({ id, type, [key]: value })))
  }

  function resize(axis: 'w' | 'h', value: number) {
    if (!supportsAspect) return
    editor.markHistoryStoppingPoint('Ebenengröße ändern')
    editor.run(() => {
      for (const shape of resizable) {
        const bounds = editor.getShapeGeometry(shape).bounds
        if (!bounds[axis]) continue
        const proportional = shape.meta.aspectLocked === true || editor.getShapeUtil(shape).isAspectRatioLocked(shape)
        const scale = value / bounds[axis]
        if (shape.type === 'design-rect' || shape.type === 'design-ellipse' || shape.type === 'frame' || shape.type === 'html') {
          editor.updateShape({
            id: shape.id, type: shape.type,
            props: { w: axis === 'w' || proportional ? shape.props.w * scale : shape.props.w,
              h: axis === 'h' || proportional ? shape.props.h * scale : shape.props.h },
          })
        } else {
          const transform = editor.getShapePageTransform(shape)
          editor.resizeShape(shape.id, { x: axis === 'w' || proportional ? scale : 1, y: axis === 'h' || proportional ? scale : 1 },
            { scaleAxisRotation: transform.rotation(), scaleOrigin: transform.applyToPoint(bounds.point), mode: 'scale_shape' })
        }
      }
    })
  }

  return <>
    <Section title="Position">
      <div className="slate-alignment" role="group" aria-label="Ausrichtung">
        {alignments.map(([key, label, icon]) => <IconButton key={key} icon={icon} label={label}
          disabled={locked || !alignable} onClick={() => {
            editor.markHistoryStoppingPoint('Ebenen ausrichten')
            if (shapes.length === 1) alignToParent(editor, shapes[0], key)
            else editor.alignShapes(shapes, key)
          }} />)}
      </div>
      <div className="slate-fields">
        <NumberField label="X" prefix="X" value={sharedValue(shapes.map(({ x }) => x))} disabled={locked} onChange={(value) => updateCoordinate('x', value)} />
        <NumberField label="Y" prefix="Y" value={sharedValue(shapes.map(({ y }) => y))} disabled={locked} onChange={(value) => updateCoordinate('y', value)} />
        <NumberField label="Drehung" prefix={<Icon name="rotation" size={14} />} suffix="°" disabled={locked}
          value={sharedValue(shapes.map(({ rotation }) => rotation * 180 / Math.PI))}
          onChange={(value) => updateCoordinate('rotation', value * Math.PI / 180)} />
        <div className="slate-flips" role="group" aria-label="Spiegelung">
          {(['horizontal', 'vertical'] as const).map((direction) => <IconButton key={direction}
            icon={direction === 'horizontal' ? 'flipX' : 'flipY'}
            label={direction === 'horizontal' ? 'Horizontal spiegeln' : 'Vertikal spiegeln'} disabled={locked || !supportsAspect}
            onClick={() => { editor.markHistoryStoppingPoint('Ebenen spiegeln'); editor.flipShapes(shapes, direction) }} />)}
        </div>
      </div>
    </Section>
    <Section title="Layout">
      <div className="slate-fields slate-fields-linked">
        <NumberField label="Breite (W)" prefix="W" value={sharedValue(dimensions.map(({ w }) => w))}
          min={1} disabled={locked || !supportsAspect} onChange={(value) => resize('w', value)} />
        <NumberField label="Höhe (H)" prefix="H" value={sharedValue(dimensions.map(({ h }) => h))}
          min={1} disabled={locked || !supportsAspect} onChange={(value) => resize('h', value)} />
        <IconButton icon={aspect ? 'link' : 'unlink'} label="Seitenverhältnis sperren" active={aspect}
          disabled={locked || !supportsAspect} onClick={() => {
            editor.markHistoryStoppingPoint('Seitenverhältnis ändern')
            editor.updateShapes(shapes.map(({ id, type }) => ({ id, type, meta: { aspectLocked: !aspect } })))
          }} />
      </div>
    </Section>
    <Section title="Erscheinungsbild">
      <div className="slate-fields">
        <NumberField label="Deckkraft" prefix="α" suffix="%" min={0} max={100} disabled={locked}
          value={sharedValue(shapes.map(({ opacity }) => opacity * 100))} onChange={(value) => updateCoordinate('opacity', value / 100)} />
        {radii.length === shapes.length && <NumberField label="Eckenradius" prefix={<Icon name="radius" size={14} />}
          min={0} disabled={locked} value={sharedValue(radii)} onChange={(radius) => {
            editor.markHistoryStoppingPoint('Eckenradius ändern')
            const props = { radius }
            editor.updateShapes(shapes.flatMap<TLShapePartial>((shape) => {
              if (shape.type === 'frame') return [{ id: shape.id, type: 'frame', props: { ...frameDesign(shape), radius } }]
              if (shape.type === 'design-rect') return [{ id: shape.id, type: 'design-rect', props } as const]
              return []
            }))
          }} />}
      </div>
    </Section>
  </>
}
