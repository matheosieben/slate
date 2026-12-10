import { useEffect, useState } from 'react'
import { GeoShapeGeoStyle, useEditor, useTools, useValue } from 'tldraw'
import { focusAgent } from '../agent/open'
import { newNotepadHere } from '../notes/actions'
import { freeSlot } from '../pipeline/results'
import { createNode, NODE_DEFS, type NodeKind, type NodeProps } from '../pipeline/model'
import { Icon, IconButton, MenuButton, type IconName } from './Icon'
import { Popover } from './Popover'

type Tool = { id: string; label: string; icon: IconName; shortcut?: string }

const move: Tool[] = [
  { id: 'select', label: 'Auswahl', icon: 'select', shortcut: 'V' },
  { id: 'hand', label: 'Hand', icon: 'hand', shortcut: 'H' },
]
const frame: Tool = { id: 'frame', label: 'Rahmen', icon: 'frame', shortcut: 'F' }
const shapes: Tool[] = [
  { id: 'design-rect', label: 'Rechteck', icon: 'rect', shortcut: 'R' },
  { id: 'design-ellipse', label: 'Ellipse', icon: 'ellipse', shortcut: 'O' },
  { id: 'line', label: 'Linie', icon: 'line', shortcut: 'L' },
  { id: 'arrow', label: 'Pfeil', icon: 'arrow', shortcut: '⇧ L' },
  { id: 'asset', label: 'Bild platzieren', icon: 'image', shortcut: '⇧ ⌘ K' },
  { id: 'rectangle', label: 'Skizzenrechteck', icon: 'rect' },
  { id: 'ellipse', label: 'Skizzenellipse', icon: 'ellipse' },
]
const draw: Tool[] = [
  { id: 'draw', label: 'Stift', icon: 'draw', shortcut: 'P' },
  { id: 'highlight', label: 'Textmarker', icon: 'highlight', shortcut: '⇧ D' },
]
const text: Tool = { id: 'text', label: 'Text', icon: 'text', shortcut: 'T' }
function ToolButton({ tool, active, choose }: { tool: Tool; active: string; choose: (tool: Tool) => void }) {
  return <IconButton icon={tool.icon} label={tool.label} shortcut={tool.shortcut}
    active={active === tool.id} onClick={() => choose(tool)} />
}

type Creator = { label: string; icon: IconName; kind: NodeKind; options?: Partial<NodeProps>; hint: string }
const creators: Creator[] = [
  { label: 'Bild generieren', icon: 'sparkles', kind: 'generate', hint: 'PNG' },
  { label: 'SVG generieren', icon: 'vector', kind: 'generate', options: { mode: 'svg', transparent: true }, hint: 'Vektor' },
  { label: 'Effekt-Studio', icon: 'sliders', kind: 'effect', hint: 'Dither / ASCII' },
  { label: 'Prompt-Karte', icon: 'prompt', kind: 'prompt', hint: 'Text' },
  { label: 'Agent-Karte', icon: 'chat', kind: 'agent', hint: 'T3-Chat' },
  { label: 'Notizblock', icon: 'notepad', kind: 'notes', hint: 'Notizen' },
]

function ToolGroup({ label, items, active, choose }: { label: string; items: Tool[]; active: string; choose: (tool: Tool) => void }) {
  const [last, setLast] = useState(items[0])
  const current = items.find((tool) => tool.id === active)
  useEffect(() => { if (current) setLast(current) }, [current])
  const shown = current ?? last
  return <div className="slate-tool-group">
    <ToolButton tool={shown} active={active} choose={choose} />
    <Popover label={label} trigger={<Icon name="chevron" size={12} />} side="up" className="slate-tool-more">
      {(close) => <><div className="slate-menu-title">{label}</div>
        {items.map((tool) => <MenuButton key={tool.id} icon={tool.icon} shortcut={tool.shortcut}
          checked={active === tool.id} onClick={() => { setLast(tool); close(); choose(tool) }}>{tool.label}</MenuButton>)}
      </>}
    </Popover>
  </div>
}

export function Toolbar() {
  const editor = useEditor()
  const tools = useTools()
  const active = useValue('slate current tool', () => {
    const tool = editor.getCurrentToolId()
    return tool === 'geo' ? editor.getStyleForNextShape(GeoShapeGeoStyle) : tool
  }, [editor])

  function choose(tool: Tool) {
    tools[tool.id]?.onSelect('toolbar')
    if (tool.id !== 'asset') editor.focus()
  }

  function addNode({ kind, options }: Creator) {
    // A notepad for where the user works: the Bereich's own (new or existing), else a further one.
    if (kind === 'notes') {
      newNotepadHere(editor)
      editor.setCurrentTool('select').focus()
      return
    }
    const center = editor.getViewportPageBounds().center
    const { w, h } = NODE_DEFS[kind]
    editor.markHistoryStoppingPoint('Karte hinzufügen')
    // Middle of the view, moved down past whatever already sits there.
    const id = createNode(editor, kind, freeSlot(editor, Math.round(center.x - w / 2), Math.round(center.y - h / 2), w, h), options)
    editor.setCurrentTool('select').select(id).focus()
    if (kind === 'agent') focusAgent(editor, id)
  }

  return <div className="slate-surface slate-toolbar" role="toolbar" aria-label="Werkzeuge">
    <ToolGroup label="Navigation" items={move} active={active} choose={choose} />
    <span className="slate-tool-divider" />
    <ToolButton tool={frame} active={active} choose={choose} />
    <ToolGroup label="Formen" items={shapes} active={active} choose={choose} />
    <ToolGroup label="Zeichnen" items={draw} active={active} choose={choose} />
    <ToolButton tool={text} active={active} choose={choose} />
    <span className="slate-tool-divider" />
    <Popover label="Generieren" trigger={<><Icon name="sparkles" /><span>Generieren</span><Icon name="chevron" size={12} /></>}
      side="up" align="end" className="slate-generate-trigger">
      {(close) => <><div className="slate-menu-title">Generieren</div>
        {creators.map((creator) => <MenuButton key={creator.label} icon={creator.icon} shortcut={creator.hint}
          onClick={() => { close(); addNode(creator) }}>{creator.label}</MenuButton>)}
      </>}
    </Popover>
  </div>
}
