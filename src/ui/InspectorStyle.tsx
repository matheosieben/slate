import { useEffect, useRef, useState } from 'react'
import {
  DefaultColorStyle, DefaultDashStyle, DefaultFillStyle, getColorValue, useEditor, useValue,
  type TLDefaultTextAlignStyle, type TLShape, type TLShapePartial,
} from 'tldraw'
import { reloadHtmlSource } from '../shapes/HtmlShapeUtil'
import { frameDesign } from '../shapes/DesignFrame'
import { useBoardUi } from './boardContext'
import { Icon, IconButton } from './Icon'
import { ChoiceField, ColorField, MIXED, NumberField, SegmentField, Section, TextField, sharedValue } from './Fields'
import { ColorSuggestions } from './ColorSuggestions'
import { ensureHexColors, hexFromColorName } from '../colors'
import { normalizeHex } from '../shapes/designStyle'
import { readSvgColor, recolorSvgShapes, svgImageAsset } from '../svgColor'

type Custom = TLShape<'frame' | 'design-rect' | 'design-ellipse'>
type Outline = TLShape<'design-rect' | 'design-ellipse'>

const FONTS = [
  ['sans', 'Geist (Sans)', <span key="sans" className="slate-font-sample" data-font="sans">Aa</span>],
  ['serif', 'Geist Serif', <span key="serif" className="slate-font-sample" data-font="serif">Aa</span>],
  ['mono', 'Geist Mono', <span key="mono" className="slate-font-sample" data-font="mono">Aa</span>],
] as const
const SIZES = [['s', 'Klein', 'S'], ['m', 'Mittel', 'M'], ['l', 'Groß', 'L'], ['xl', 'Sehr groß', 'XL']] as const
const ALIGNS = [
  ['start', 'Links', <Icon key="l" name="text-left" size={14} />],
  ['middle', 'Zentriert', <Icon key="c" name="text-center" size={14} />],
  ['end', 'Rechts', <Icon key="r" name="text-right" size={14} />],
] as const
const DASHES = [['solid', 'Durchgezogen'], ['dashed', 'Gestrichelt'], ['dotted', 'Gepunktet'], ['draw', 'Freihand']] as const
const SKETCH_FILLS = [['none', 'Keine'], ['solid', 'Deckend'], ['semi', 'Halbdeckend'], ['pattern', 'Muster'], ['fill', 'Vollständig'], ['lined-fill', 'Schraffiert']] as const

function hasPaint(shape: TLShape): shape is Custom {
  return shape.type === 'frame' || shape.type === 'design-rect' || shape.type === 'design-ellipse'
}

function hasOutline(shape: TLShape): shape is Outline {
  return shape.type === 'design-rect' || shape.type === 'design-ellipse'
}

function ShapePaint({ shapes, locked }: { shapes: Custom[]; locked: boolean }) {
  const editor = useEditor()
  const paints = shapes.map((shape) => shape.type === 'frame' ? frameDesign(shape) : shape.props)
  const outlines = shapes.filter(hasOutline)
  const fill = sharedValue(paints.map((props) => props.fill))
  const stroke = sharedValue(outlines.map((shape) => shape.props.stroke))
  const opacity = sharedValue(paints.map((props) => props.fillOpacity * 100))
  const width = sharedValue(outlines.map((shape) => shape.props.strokeWidth))

  function updateFill(props: { fill?: string | null; fillOpacity?: number }, mark = true) {
    if (mark) editor.markHistoryStoppingPoint('Füllung ändern')
    editor.updateShapes(shapes.map((shape): TLShapePartial => shape.type === 'frame'
      ? { id: shape.id, type: 'frame', props: { ...frameDesign(shape), ...props } }
      : { id: shape.id, type: shape.type, props }))
  }

  function updateStroke(props: { stroke?: string | null; strokeWidth?: number }, mark = true) {
    if (mark) editor.markHistoryStoppingPoint('Kontur ändern')
    editor.updateShapes(outlines.map(({ id, type }) => ({ id, type, props })))
  }

  return <>
    <Section title="Füllung" action={<IconButton icon={fill === null ? 'plus' : 'minus'}
      label={fill === null ? 'Füllung hinzufügen' : 'Füllung entfernen'} disabled={locked}
      onClick={() => updateFill({ fill: fill === null ? '#D9D9D9' : null })} />}>
      {fill !== null && <div className="slate-fields slate-fields-paint">
        <ColorField label="Füllung" value={fill} alpha={opacity === MIXED ? undefined : opacity / 100} disabled={locked}
          onBegin={() => editor.markHistoryStoppingPoint('Füllung ändern')}
          onChange={(color, alpha) => updateFill({ fill: color, ...(alpha !== undefined ? { fillOpacity: alpha } : {}) }, false)} />
        <NumberField label="Fülldeckkraft" prefix="α" suffix="%" min={0} max={100} value={opacity}
          onChange={(percent) => updateFill({ fillOpacity: percent / 100 })} disabled={locked} />
      </div>}
      {fill !== null && fill !== MIXED && <ColorSuggestions value={fill} disabled={locked} onPick={(color) => updateFill({ fill: color })} />}
    </Section>
    {outlines.length === shapes.length && <Section title="Kontur"
      action={<IconButton icon={stroke === null ? 'plus' : 'minus'}
        label={stroke === null ? 'Kontur hinzufügen' : 'Kontur entfernen'} disabled={locked}
        onClick={() => updateStroke({ stroke: stroke === null ? '#000000' : null })} />}>
      {stroke !== null && <div className="slate-fields slate-fields-paint">
        <ColorField label="Kontur" value={stroke} disabled={locked} onBegin={() => editor.markHistoryStoppingPoint('Kontur ändern')}
          onChange={(color) => updateStroke({ stroke: color }, false)} />
        <NumberField label="Konturstärke" prefix="W" min={0} value={width} disabled={locked}
          onChange={(value) => updateStroke({ strokeWidth: value })} />
      </div>}
    </Section>}
  </>
}

function Effects({ shapes, locked }: { shapes: Custom[]; locked: boolean }) {
  const editor = useEditor()
  const shadow = sharedValue(shapes.map((shape) => shape.meta.dropShadow === true))
  const enabled = shadow !== false
  return <Section title="Effekte" action={<IconButton icon={enabled ? 'minus' : 'plus'}
    label={enabled ? 'Schlagschatten entfernen' : 'Schlagschatten hinzufügen'} disabled={locked}
    onClick={() => {
      editor.markHistoryStoppingPoint('Schlagschatten ändern')
      editor.updateShapes(shapes.map(({ id, type }) => ({ id, type, meta: { dropShadow: !enabled } })))
    }} />}>
    {enabled && <div className="slate-effect"><Icon name="effect" size={14} />{shadow === true ? 'Schlagschatten' : 'Mixed'}</div>}
  </Section>
}

function SketchPaint({ shapes, locked }: { shapes: TLShape[]; locked: boolean }) {
  const editor = useEditor()
  const colors = useValue('slate sketch palette', () => editor.getCurrentTheme().colors[editor.getColorMode()], [editor])
  const colorValues = shapes.flatMap((shape) => editor.getShapeStyleIfExists(shape, DefaultColorStyle) ?? [])
  const dashValues = shapes.flatMap((shape) => editor.getShapeStyleIfExists(shape, DefaultDashStyle) ?? [])
  const fillValues = shapes.flatMap((shape) => editor.getShapeStyleIfExists(shape, DefaultFillStyle) ?? [])
  if (colorValues.length !== shapes.length) return null
  const color = sharedValue(colorValues)
  const hex = color === MIXED ? MIXED : hexFromColorName(color) ?? normalizeHex(getColorValue(colors, color, 'solid')) ?? null

  return <Section title="Farbe">
    <ColorField label="Farbe" value={hex} disabled={locked}
      onBegin={() => editor.markHistoryStoppingPoint('Farbe ändern')}
      onChange={(value) => {
        const [name] = ensureHexColors(editor, [value])
        if (name) editor.setStyleForSelectedShapes(DefaultColorStyle, name)
      }} />
    {hex !== MIXED && <ColorSuggestions value={hex} disabled={locked} onPick={(value) => {
      const [name] = ensureHexColors(editor, [value])
      if (!name) return
      editor.markHistoryStoppingPoint('Farbe ändern')
      editor.setStyleForSelectedShapes(DefaultColorStyle, name)
    }} />}
    {fillValues.length === shapes.length && <ChoiceField label="Füllung" value={sharedValue(fillValues)}
      choices={SKETCH_FILLS} onChange={(value) => {
        editor.markHistoryStoppingPoint('Füllart ändern')
        editor.setStyleForSelectedShapes(DefaultFillStyle, value)
      }} disabled={locked} />}
    {dashValues.length === shapes.length && <ChoiceField label="Linienart" value={sharedValue(dashValues)}
      choices={DASHES} onChange={(value) => {
        editor.markHistoryStoppingPoint('Linienart ändern')
        editor.setStyleForSelectedShapes(DefaultDashStyle, value)
      }} disabled={locked} />}
  </Section>
}

function Typography({ shapes, locked }: { shapes: TLShape<'text' | 'note'>[]; locked: boolean }) {
  const editor = useEditor()
  return <Section title="Typografie">
    <SegmentField label="Schrift" value={sharedValue(shapes.map(({ props }) => props.font === 'draw' ? 'sans' : props.font))}
      choices={FONTS} disabled={locked} onChange={(font) => {
        editor.markHistoryStoppingPoint('Schrift ändern')
        editor.updateShapes(shapes.map(({ id, type }) => ({ id, type, props: { font } })))
      }} />
    <SegmentField label="Größe" value={sharedValue(shapes.map(({ props }) => props.size))}
      choices={SIZES} disabled={locked} onChange={(size) => {
        editor.markHistoryStoppingPoint('Schriftgröße ändern')
        editor.updateShapes(shapes.map(({ id, type }) => ({ id, type, props: { size } })))
      }} />
    <SegmentField label="Ausrichtung" value={sharedValue(shapes.map((shape) => shape.type === 'text' ? shape.props.textAlign
      : shape.props.align.replace('-legacy', '') as TLDefaultTextAlignStyle))}
      choices={ALIGNS} disabled={locked} onChange={(align) => {
        editor.markHistoryStoppingPoint('Textausrichtung ändern')
        editor.updateShapes(shapes.map(({ id, type }) => type === 'text'
          ? { id, type, props: { textAlign: align } } : { id, type, props: { align } }))
      }} />
  </Section>
}

function HtmlFields({ shapes, locked }: { shapes: TLShape<'html'>[]; locked: boolean }) {
  const editor = useEditor()
  function update(key: 'src' | 'title', value: string) {
    editor.markHistoryStoppingPoint('HTML-Ebene ändern')
    editor.updateShapes(shapes.map(({ id, type }) => ({ id, type, props: { [key]: value } })))
  }
  return <Section title="HTML">
    <div className="slate-html-fields">
      <TextField label="HTML-Quelle" value={sharedValue(shapes.map(({ props }) => props.src))} onChange={(src) => update('src', src)} disabled={locked} />
      <TextField label="HTML-Titel" value={sharedValue(shapes.map(({ props }) => props.title))} onChange={(title) => update('title', title)} disabled={locked} />
      <button className="slate-action" type="button" disabled={locked || shapes.every(({ props }) => !props.src)}
        onClick={() => {
          editor.markHistoryStoppingPoint('HTML-Inhalt neu laden')
          editor.updateShapes(shapes.filter(({ props }) => props.src).map(({ id, type, props }) =>
            ({ id, type, props: { src: reloadHtmlSource(props.src) } })))
        }}>Neu laden</button>
    </div>
  </Section>
}

function SvgPaint({ shapes, locked }: { shapes: TLShape[]; locked: boolean }) {
  const editor = useEditor()
  const { board } = useBoardUi()
  const entries = shapes.flatMap((shape) => {
    const entry = svgImageAsset(editor, shape)
    return entry ? [entry] : []
  })
  const key = entries.map((entry) => `${entry.shape.id}:${entry.src}`).join('|')
  const [colors, setColors] = useState<(string | null)[] | null>(null)
  const pending = useRef<{ hex: string; mark: boolean } | null>(null)
  const busy = useRef(false)

  useEffect(() => {
    let active = true
    void Promise.all(entries.map((entry) => readSvgColor(entry.src))).then((found) => {
      if (active) setColors(found)
    })
    return () => { active = false }
  }, [key])

  if (!colors || colors.length !== entries.length || colors.some((color) => !color)) return null
  const hex = sharedValue(colors as string[])

  function apply(next: string, mark: boolean) {
    const normalized = normalizeHex(next)
    if (!normalized) return
    setColors(entries.map(() => normalized))
    pending.current = { hex: normalized, mark }
    if (busy.current) return
    busy.current = true
    void (async () => {
      try {
        while (pending.current) {
          const job = pending.current
          pending.current = null
          const live = entries.map((entry) => editor.getShape(entry.shape.id)).filter((shape): shape is TLShape => Boolean(shape))
          await recolorSvgShapes(editor, job.hex, live, board, job.mark)
        }
      } finally {
        busy.current = false
      }
    })()
  }

  return <Section title="Farbe">
    <ColorField label="SVG-Farbe" value={hex} disabled={locked}
      onBegin={() => editor.markHistoryStoppingPoint('SVG-Farbe ändern')}
      onChange={(value) => apply(value, false)} />
    {hex !== MIXED && <ColorSuggestions value={hex} disabled={locked} onPick={(value) => apply(value, true)} />}
  </Section>
}

export function InspectorStyle({ shapes, locked }: { shapes: TLShape[]; locked: boolean }) {
  const editor = useEditor()
  const painted = shapes.filter(hasPaint)
  const text = shapes.filter((shape) => shape.type === 'text' || shape.type === 'note')
  const html = shapes.filter((shape) => shape.type === 'html')
  const svgs = shapes.filter((shape) => Boolean(svgImageAsset(editor, shape)))
  return <>
    {painted.length === shapes.length ? <><ShapePaint shapes={painted} locked={locked} /><Effects shapes={painted} locked={locked} /></>
      : svgs.length === shapes.length ? <SvgPaint shapes={svgs} locked={locked} />
      : <SketchPaint shapes={shapes} locked={locked} />}
    {text.length === shapes.length && <Typography shapes={text} locked={locked} />}
    {html.length === shapes.length && <HtmlFields shapes={html} locked={locked} />}
  </>
}
