import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type MouseEvent } from 'react'
import { isNotesCard, padOfCard, renamePad } from '../notes/model'
import { getIndexBetween, useEditor, useValue, type TLParentId, type TLShape, type TLShapeId } from 'tldraw'
import { Icon, IconButton } from './Icon'
import { shapeKind, shapeName } from './shapeNames'

const LAYER_DRAG = 'application/x-slate-layer'

function LayerList({ parent, depth, ancestors }: { parent: TLParentId; depth: number; ancestors: boolean }) {
  const editor = useEditor()
  // Pipeline wires belong to their cards; listing each one as a layer is noise.
  const ids = useValue('slate layer children', () => editor.getSortedChildIdsForParent(parent)
    .filter((id) => editor.getShape(id)?.type !== 'pipeline-connection'), [editor, parent])
  return <ul className="slate-layer-list">
    {[...ids].reverse().map((id, index) => <Layer key={id} id={id} depth={depth}
      hiddenParent={ancestors} above={ids[ids.length - index]} below={ids[ids.length - index - 2]} />)}
  </ul>
}

function Layer({ id, depth, hiddenParent, above, below }: {
  id: TLShapeId; depth: number; hiddenParent: boolean; above?: TLShapeId; below?: TLShapeId
}) {
  const editor = useEditor()
  const shape = useValue('slate layer shape', () => editor.getShape(id), [editor, id])
  const selected = useValue('slate layer selected', () => editor.getSelectedShapeIds().includes(id), [editor, id])
  const locked = useValue('slate layer locked', () => !!shape && editor.isShapeOrAncestorLocked(shape), [editor, shape])
  const [expanded, setExpanded] = useState(true)
  const [renaming, setRenaming] = useState(false)
  const [over, setOver] = useState(false)
  const renameInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (renaming) renameInput.current?.select()
  }, [renaming])

  if (!shape) return null
  const current: TLShape = shape
  const hidden = current.meta.hidden === true
  const [kind, icon] = shapeKind(current)
  const name = shapeName(current, editor.getShapeUtil(current).getText(current))
  const container = current.type === 'frame' || current.type === 'group'

  function select(event: MouseEvent) {
    if (hidden || hiddenParent) return
    editor.setCurrentTool('select')
    const ids = editor.getSelectedShapeIds()
    editor.setSelectedShapes(event.shiftKey || event.metaKey || event.ctrlKey
      ? ids.includes(id) ? ids.filter((candidate) => candidate !== id) : [...ids, id]
      : [id])
  }

  function rename(value: string) {
    const next = value.trim()
    setRenaming(false)
    if (!next || next === name) return
    editor.markHistoryStoppingPoint('Ebene umbenennen')
    // A Notizblock card is named after its notepad: renaming it renames the notepad.
    if (isNotesCard(current)) renamePad(editor, padOfCard(editor, current), next)
    else if (current.type === 'frame') editor.updateShape({ id, type: 'frame', props: { name: next } })
    else if (current.type === 'html') editor.updateShape({ id, type: 'html', props: { title: next } })
    else editor.updateShape({ id, type: current.type, meta: { name: next } })
  }

  function toggleHidden() {
    editor.markHistoryStoppingPoint('Ebenensichtbarkeit ändern')
    editor.run(() => {
      editor.updateShape({ id, type: current.type, meta: { hidden: !hidden } })
      if (!hidden) editor.setSelectedShapes(editor.getSelectedShapeIds().filter((shapeId) => !editor.isShapeHidden(shapeId)))
    }, { ignoreShapeLock: true })
  }

  function reorder(direction: 'up' | 'down') {
    const neighborId = direction === 'up' ? above : below
    const neighbor = neighborId && editor.getShape(neighborId)
    if (!neighbor) return
    const siblings = editor.getSortedChildIdsForParent(current.parentId)
    const neighborIndex = siblings.indexOf(neighbor.id)
    const outer = editor.getShape(siblings[neighborIndex + (direction === 'up' ? 1 : -1)])
    const index = direction === 'up' ? getIndexBetween(neighbor.index, outer?.index)
      : getIndexBetween(outer?.index, neighbor.index)
    editor.markHistoryStoppingPoint('Ebene verschieben')
    editor.updateShape({ id, type: current.type, index })
  }

  function drop(event: DragEvent) {
    const source = editor.getShape(event.dataTransfer.getData(LAYER_DRAG) as TLShapeId)
    setOver(false)
    if (!source || !container || source.id === id || editor.hasAncestor(id, source.id) ||
      editor.isShapeOrAncestorLocked(source) || locked) return
    event.preventDefault()
    editor.markHistoryStoppingPoint('Ebene in Rahmen verschieben')
    editor.reparentShapes([source.id], id)
    setExpanded(true)
  }

  return <li>
    <div className="slate-layer" data-selected={selected} data-hidden={hidden || hiddenParent} data-over={over}
      style={{ '--slate-depth': depth } as CSSProperties}
      draggable={!locked && !renaming} onDragStart={(event) => {
        event.dataTransfer.setData(LAYER_DRAG, id)
        event.dataTransfer.effectAllowed = 'move'
      }} onDragOver={(event) => {
        if (!container || locked || !event.dataTransfer.types.includes(LAYER_DRAG)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        setOver(true)
      }} onDragLeave={() => setOver(false)} onDrop={drop}
      onPointerEnter={() => { if (!hidden && !hiddenParent && !selected) editor.setHintingShapes([id]) }}
      onPointerLeave={() => { if (editor.getHintingShapeIds().includes(id)) editor.setHintingShapes([]) }}>
      {container
        ? <button className="slate-layer-disclosure" type="button" aria-label={expanded ? 'Unterebenen zuklappen' : 'Unterebenen aufklappen'}
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}><Icon name="chevron" size={12} /></button>
        : <span className="slate-layer-spacer" />}
      <Icon name={icon} size={15} />
      {renaming
        ? <input ref={renameInput} aria-label="Ebenenname" defaultValue={name} onBlur={(event) => rename(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') { event.currentTarget.value = name; event.currentTarget.blur() }
          }} />
        : <button className="slate-layer-name" type="button" aria-label={name}
          aria-pressed={selected} onClick={select}
          onDoubleClick={() => { if (!locked) setRenaming(true) }}
          onKeyDown={(event) => { if (event.key === 'F2' && !locked) { event.preventDefault(); setRenaming(true) } }}
        >{name}</button>}
      <div className="slate-layer-actions">
        <IconButton icon="up" label={`${name} nach vorne`} disabled={locked || !above} onClick={() => reorder('up')} size={12} />
        <IconButton icon="down" label={`${name} nach hinten`} disabled={locked || !below} onClick={() => reorder('down')} size={12} />
        <IconButton icon={hidden ? 'eyeOff' : 'eye'} label={`${name} ${hidden ? 'einblenden' : 'ausblenden'}`}
          active={hidden} onClick={toggleHidden} size={13} />
        <IconButton icon={current.isLocked ? 'lock' : 'unlock'} label={`${name} ${current.isLocked ? 'entsperren' : 'sperren'}`}
          active={current.isLocked} disabled={locked && !current.isLocked} onClick={() => {
            editor.markHistoryStoppingPoint('Ebenensperre ändern')
            editor.toggleLock([id])
          }} size={13} />
      </div>
      {name !== kind && <span className="slate-layer-kind">{kind}</span>}
    </div>
    {container && expanded && <LayerList parent={id} depth={depth + 1} ancestors={hidden || hiddenParent} />}
  </li>
}

export function Layers() {
  const editor = useEditor()
  const page = useValue('slate layers page', () => editor.getCurrentPage(), [editor])
  const count = useValue('slate layer count', () => editor.getCurrentPageShapes().filter((shape) => shape.type !== 'pipeline-connection').length, [editor])
  useEffect(() => () => { editor.setHintingShapes([]) }, [editor])

  return <>
    <div className="slate-layers-page"><span>{page.name}</span><span>{count}</span></div>
    <div className="slate-layers-scroll">
      {count ? <LayerList parent={page.id} depth={0} ancestors={false} /> : <p>Noch keine Ebenen</p>}
    </div>
  </>
}
