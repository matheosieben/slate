import type { TLShape } from 'tldraw'
import { NODE_DEFS, nodeLabel } from '../pipeline/model'
import type { IconName } from './Icon'

const names: Partial<Record<TLShape['type'], [string, IconName]>> = {
  'design-rect': ['Rechteck', 'rect'], 'design-ellipse': ['Ellipse', 'ellipse'],
  frame: ['Rahmen', 'frame'], text: ['Text', 'text'], note: ['Notiz', 'note'],
  image: ['Bild', 'image'], video: ['Video', 'image'], line: ['Linie', 'line'], arrow: ['Pfeil', 'arrow'],
  draw: ['Zeichnung', 'draw'], highlight: ['Markierung', 'highlight'], geo: ['Skizzenform', 'rect'],
  group: ['Gruppe', 'group'], html: ['HTML', 'html'], 'pipeline-node': ['Karte', 'sparkles'],
  'pipeline-connection': ['Verbindung', 'wire'], bookmark: ['Lesezeichen', 'link'], embed: ['Einbettung', 'html'],
}

export function shapeKind(shape: TLShape): [string, IconName] {
  if (shape.type === 'pipeline-node' && shape.props.kind === 'agent') return [nodeLabel(shape), 'chat']
  if (shape.type === 'pipeline-node' && shape.props.kind === 'notes') return ['Notizblock', 'notepad']
  return names[shape.type] ?? ['Ebene', 'layers']
}

export function shapeName(shape: TLShape, text = '') {
  if (shape.type === 'frame') return shape.props.name.trim() || 'Rahmen'
  if (shape.type === 'html') return shape.props.title.trim() || 'HTML'
  if (typeof shape.meta.name === 'string' && shape.meta.name.trim()) return shape.meta.name.trim()
  // Cards are told apart by their prompt; an empty card keeps its kind's label.
  if (shape.type === 'pipeline-node' && shape.props.kind === 'agent') return nodeLabel(shape)
  if (shape.type === 'pipeline-node' && shape.props.kind === 'notes') return 'Notizblock'
  if (shape.type === 'pipeline-node') return shape.props.prompt.trim().split('\n')[0]?.slice(0, 80) || NODE_DEFS[shape.props.kind].label
  return text.trim().split('\n')[0]?.slice(0, 80) || shapeKind(shape)[0]
}
