import { useEditor, useValue } from 'tldraw'
import { DEFAULT_AREA_NAME, isArea } from '../areas/model'
import { boardProjectMeta, resolveProjectPath, setBoardProject, useChatList } from '../chat/projects'
import { useBoardUi } from './boardContext'
import { ExportSection } from './ExportSection'
import { Section } from './Fields'
import { Icon, IconButton } from './Icon'
import { InspectorGeometry } from './InspectorGeometry'
import { InspectorStyle } from './InspectorStyle'
import { shapeKind } from './shapeNames'

function PageDetails() {
  const editor = useEditor()
  const { board } = useBoardUi()
  const mode = useValue('slate page background', () => editor.getColorMode(), [editor])
  const page = useValue('slate inspector page', () => editor.getCurrentPage().name, [editor])
  const explicitProject = useValue('slate board t3 project', () => boardProjectMeta(editor), [editor])
  const { projects, available } = useChatList(true)
  const effectiveProject = resolveProjectPath(board, projects, explicitProject)
  return <Section title="Seite">
    <div className="slate-page-info"><span>Board</span><strong>{board}</strong></div>
    <div className="slate-page-info"><span>Seite</span><strong>{page}</strong></div>
    <div className="slate-page-info"><span>Hintergrund</span><strong><i />{mode === 'dark' ? '#1E1E1E' : '#F5F5F5'}</strong></div>
    {available && projects.length > 0 && <div className="slate-page-info">
      <span>T3-Ordner</span>
      <label className="slate-page-select" data-tooltip="Standard-Projekt in T3 Code für neue Agent-Karten und Chats auf diesem Board">
        <select value={effectiveProject} aria-label="T3-Ordner" onChange={(event) => setBoardProject(editor, event.target.value)}>
          {projects.map((entry) => <option key={entry.path} value={entry.path}>{entry.name}</option>)}
        </select>
        <Icon name="chevron" size={11} />
      </label>
    </div>}
  </Section>
}

export function DesignPanel({ close }: { close: () => void }) {
  const editor = useEditor()
  const shapes = useValue('slate design selection', () => editor.getSelectedShapes(), [editor])
  const locked = useValue('slate design locked', () => shapes.some((shape) => editor.isShapeOrAncestorLocked(shape)), [editor, shapes])
  const selectedArea = shapes.length === 1 && isArea(shapes[0]) ? shapes[0] : undefined
  const [kind, icon] = shapes.length === 0 ? ['Seite', 'layers'] as const
    : selectedArea ? [selectedArea.props.name.trim() || DEFAULT_AREA_NAME, 'areas'] as const
    : shapes.every((shape) => shape.type === shapes[0].type) ? shapeKind(shapes[0]) : ['Auswahl', 'layers'] as const

  return <aside className="slate-surface slate-inspector" aria-label="Design">
    <div className="slate-panel-heading"><Icon name="inspect" /><h2>Design</h2>
      <div className="slate-mobile-inspector-close"><IconButton icon="close" label="Design schließen" onClick={close} size={14} /></div>
    </div>
    {shapes.length > 0 && <div className="slate-inspector-selection">
      <span className="slate-selection-icon"><Icon name={icon} size={15} /></span><strong>{kind}</strong>
      {locked && <Icon name="lock" size={13} />}
      {shapes.length > 1 && <span className="slate-selection-count">{shapes.length} Ebenen</span>}
    </div>}
    <div className="slate-inspector-scroll" key={shapes.map(({ id }) => id).join(',')}>
      {shapes.length ? <>
        <InspectorGeometry shapes={shapes} locked={locked} />
        <InspectorStyle shapes={shapes} locked={locked} />
      </> : <PageDetails />}
      <ExportSection />
    </div>
  </aside>
}
