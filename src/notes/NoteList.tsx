import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type RefObject } from 'react'
import { useValue, type Editor, type TLShapeId } from 'tldraw'
import { LIBRARY_DRAG, type LibraryItem } from '../library/actions'
import { useStop } from '../pipeline/stop'
import { Icon } from '../ui/Icon'
import { attachSelection, fileImages, libraryImages, noteToGenerator } from './actions'
import { autoBulletOnChange, handleListKey, parseNoteBlocks } from './format'
import { thumbSrc } from '../assets'
import {
  addNote, attachToNote, getNotes, isFoldable, isNotesCard, MAX_NOTE_TEXT, newNoteId, noteSummary, noteTime, notesDropTarget,
  MAIN_PAD, removeNote, updateNote,
  type Note, type NoteImage,
} from './model'
import './notes.css'

/**
 * The notes of the board's notepad, shared by the „Notizen“ panel and the Notizblock card. The
 * last entry is always an empty note: typing into it creates the note (and a new empty one).
 */

type Zone = 'panel' | TLShapeId

const message = (error: unknown) => error instanceof Error ? error.message : String(error)
const accepts = (data: DataTransfer) => data.types.includes(LIBRARY_DRAG) || data.types.includes('Files')

/** Images dropped from Finder, the „Bilder“ panel or another note. */
function droppedImages(board: string, data: DataTransfer) {
  if (data.types.includes(LIBRARY_DRAG)) return libraryImages(board, JSON.parse(data.getData(LIBRARY_DRAG)) as LibraryItem[])
  return fileImages(board, [...data.files])
}

/** Grows a textarea with its text (also when the card gets narrower or wider). `shown` re-measures
 *  when the textarea mounts again (a collapsed note renders none). */
function useAutoSize(field: RefObject<HTMLTextAreaElement | null>, text: string, shown: boolean) {
  const fit = () => {
    const element = field.current
    if (!element) return
    element.style.height = '0px'
    element.style.height = `${element.scrollHeight}px`
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(fit, [text, shown])
  useEffect(() => {
    const element = field.current
    if (!element) return
    let width = element.clientWidth
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return
      width = element.clientWidth
      fit()
    })
    observer.observe(element)
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown])
}

/** Whether the canvas selection holds something a note can take. */
export function useAttachableSelection(editor: Editor) {
  return useValue('slate notes selection', () => editor.getSelectedShapes()
    .some((shape) => shape.type !== 'pipeline-connection' && !isNotesCard(shape)), [editor])
}

type ItemProps = {
  editor: Editor; board: string; note: Note; draft: boolean; over: boolean; readOnly: boolean; canAttach: boolean
  onCreate: () => void; onError: (error: string) => void
}

function NoteItem({ editor, board, note, draft, over, readOnly, canAttach, onCreate, onError }: ItemProps) {
  const stop = useStop(editor)
  const field = useRef<HTMLTextAreaElement>(null)
  const article = useRef<HTMLElement>(null)
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [editing, setEditing] = useState(false)
  const pendingCaret = useRef<number | null>(null)
  const collapsed = !draft && note.collapsed === true
  const foldable = !draft && (collapsed || isFoldable(note))
  const showEditor = draft || editing || !note.text
  useAutoSize(field, note.text, !collapsed && showEditor)

  // Restore caret position after programmatic list edits (auto-bullet, Enter, Backspace, Tab) or entering edit mode.
  useLayoutEffect(() => {
    const caret = pendingCaret.current
    const element = field.current
    if (caret === null || !element || !showEditor || collapsed) return
    pendingCaret.current = null
    if (document.activeElement !== element) element.focus({ preventScroll: true })
    const pos = Math.min(caret, element.value.length)
    element.setSelectionRange(pos, pos)
  }, [note.text, showEditor, collapsed])

  useEffect(() => {
    if (!armed && !done) return
    const timeout = setTimeout(() => { setArmed(false); setDone('') }, armed ? 3000 : 2200)
    return () => clearTimeout(timeout)
  }, [armed, done])

  function change(text: string, caret?: number) {
    if (caret !== undefined) pendingCaret.current = caret
    try {
      if (!draft) return void updateNote(editor, note.id, { text })
      if (!text) return
      addNote(editor, { id: note.id, text, pad: note.pad })
      onCreate()
    } catch (error) {
      onError(message(error))
    }
  }

  function startEditing(caret?: number) {
    if (readOnly) return
    pendingCaret.current = caret ?? note.text.length
    setEditing(true)
  }

  async function run(task: () => Promise<unknown> | unknown, success = '') {
    setBusy(true)
    onError('')
    try {
      await task()
      if (success) setDone(success)
    } catch (error) {
      onError(message(error))
    } finally {
      setBusy(false)
    }
  }

  /** The empty note becomes a real one when something is attached to it. */
  function attach(images: NoteImage[]) {
    if (!draft) return attachToNote(editor, note.id, images)
    addNote(editor, { id: note.id, images, pad: note.pad })
    onCreate()
  }

  function toggleFold() {
    try {
      updateNote(editor, note.id, { collapsed: !collapsed })
    } catch (error) {
      onError(message(error))
    }
  }

  // An emptied note disappears once the focus has left it.
  function cleanUp() {
    if (draft) return
    setTimeout(() => {
      const current = getNotes(editor).find((entry) => entry.id === note.id)
      if (!current || current.text.trim() || current.images.length) return
      if (article.current?.contains(document.activeElement)) return
      removeNote(editor, note.id)
    }, 200)
  }

  return <article ref={article} className="slate-note" data-note-id={note.id} data-draft={draft || undefined}
    data-by={note.by ? true : undefined} data-over={over || undefined} data-collapsed={collapsed || undefined}>
    {foldable && <button {...stop} type="button" className="slate-note-fold" disabled={readOnly} aria-expanded={!collapsed}
      aria-label={collapsed ? 'Notiz aufklappen' : 'Notiz einklappen'} data-tooltip={collapsed ? 'Aufklappen' : 'Einklappen – nur die erste Zeile zeigen'}
      onClick={toggleFold}>
      <Icon name={collapsed ? 'chevronRight' : 'chevron'} size={12} />
    </button>}
    {note.by && <span className="slate-note-by">{note.by}</span>}
    {collapsed ? <Summary note={note} readOnly={readOnly} stop={stop} onOpen={toggleFold} /> : <>
    {showEditor ? <textarea {...stop} ref={field} className="slate-note-text" value={note.text} rows={1} readOnly={readOnly} maxLength={MAX_NOTE_TEXT}
      placeholder={draft ? 'Neue Notiz …' : ''} aria-label={draft ? 'Neue Notiz' : 'Notiz'} spellCheck
      onFocus={() => setEditing(true)}
      onChange={(event) => {
        const next = event.currentTarget.value
        const caret = event.currentTarget.selectionStart ?? next.length
        const converted = autoBulletOnChange(note.text, next, caret)
        if (converted) change(converted.value, converted.caret)
        else change(next)
      }}
      onBlur={() => { setEditing(false); cleanUp() }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') { event.currentTarget.blur(); return }
        if (readOnly) return
        const element = event.currentTarget
        const edit = handleListKey(
          event.key,
          { shift: event.shiftKey, ctrl: event.ctrlKey, meta: event.metaKey, alt: event.altKey },
          element.value,
          element.selectionStart ?? element.value.length,
          element.selectionEnd ?? element.value.length,
        )
        if (edit) {
          event.preventDefault()
          change(edit.value, edit.caret)
        }
      }}
      onPaste={(event) => {
        const files = [...event.clipboardData.files].filter((file) => file.type.startsWith('image/'))
        if (!files.length || readOnly) return
        event.preventDefault()
        void run(async () => attach(await fileImages(board, files)))
      }} />
      : <NoteView text={note.text} readOnly={readOnly} stop={stop} onEdit={startEditing} />}
    {note.images.length > 0 && <div className="slate-note-images">
      {note.images.map((image) => <figure key={image.src} className="slate-note-image">
        <img {...stop} src={thumbSrc(image.src, 256)} alt={image.name ?? 'Bild'} draggable={!readOnly}
          data-tooltip="Ziehen: auf den Canvas oder auf eine Generator-Karte"
          onDragStart={(event) => {
            const item: LibraryItem = { kind: 'pin', key: image.src, src: image.src, w: image.w, h: image.h, name: image.name ?? '' }
            event.dataTransfer.setData(LIBRARY_DRAG, JSON.stringify([item]))
            event.dataTransfer.effectAllowed = 'copy'
          }} />
        {!readOnly && <button {...stop} type="button" className="slate-note-image-remove" aria-label="Bild aus der Notiz entfernen"
          data-tooltip="Aus der Notiz entfernen" onClick={() => void run(() => updateNote(editor, note.id,
            { images: note.images.filter((entry) => entry.src !== image.src) }))}>
          <Icon name="close" size={10} />
        </button>}
      </figure>)}
    </div>}
    {!draft && <footer className="slate-note-actions">
      <span className="slate-note-meta" role="status">{done || noteTime(note.at)}</span>
      {!readOnly && <span className="slate-note-tools">
        <button {...stop} type="button" disabled={busy} aria-label="In Generierung übernehmen"
          data-tooltip="In Generierung übernehmen – Text als Prompt, Bilder als Referenzen (in die ausgewählte Generator-Karte oder eine neue)"
          onClick={() => void run(() => noteToGenerator(editor, note.id), 'In Generierung übernommen')}>
          <Icon name="sparkles" size={13} />
        </button>
        <button {...stop} type="button" disabled={busy || !canAttach} aria-label="Auswahl anhängen"
          data-tooltip={canAttach ? 'Auswahl vom Canvas an diese Notiz hängen' : 'Erst etwas auf dem Canvas auswählen'}
          onClick={() => void run(() => attachSelection(editor, board, note.id, editor.getSelectedShapeIds(), note.pad), 'Angehängt')}>
          <Icon name={busy ? 'loader' : 'paperclip'} size={13} className={busy ? 'pipeline-spin' : undefined} />
        </button>
        <button {...stop} type="button" data-armed={armed || undefined} aria-label={armed ? 'Notiz wirklich löschen' : 'Notiz löschen'}
          data-tooltip={armed ? 'Nochmal klicken: endgültig löschen' : 'Notiz löschen'}
          onClick={() => { if (!armed) return setArmed(true); void run(() => removeNote(editor, note.id)) }}>
          <Icon name="trash" size={13} />
        </button>
      </span>}
    </footer>}
    </>}
  </article>
}

/** Rendered note text with real bullet/numbered lists and hanging indents; clicking enters edit mode. */
function NoteView({ text, readOnly, stop, onEdit }: {
  text: string; readOnly: boolean; stop: ReturnType<typeof useStop>; onEdit: (caret?: number) => void
}) {
  const blocks = parseNoteBlocks(text)
  const click = (event: React.MouseEvent<HTMLDivElement>) => {
    if (readOnly) return
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-end]') : null
    const end = target?.dataset.end ? Number(target.dataset.end) : undefined
    onEdit(Number.isFinite(end) ? end : undefined)
  }
  return <div {...stop} className="slate-note-view" role={readOnly ? undefined : 'textbox'} aria-label="Notiz"
    tabIndex={readOnly ? undefined : 0} onClick={click}
    onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) onEdit() }}>
    {blocks.map((block, i) => {
      if (block.kind === 'bullets') {
        return <ul key={i} className="slate-note-bullets">
          {block.items.map((item, j) => <li key={j} data-indent={item.indent || undefined} data-end={item.end}>
            <span className="slate-note-bullet-dot" aria-hidden="true" />
            <span>{item.text || '\u00a0'}</span>
          </li>)}
        </ul>
      }
      if (block.kind === 'ordered') {
        return <ol key={i} className="slate-note-ordered">
          {block.items.map((item, j) => <li key={j} data-indent={item.indent || undefined} data-end={item.end}>
            <span className="slate-note-ordered-num" aria-hidden="true">{item.num}</span>
            <span>{item.text || '\u00a0'}</span>
          </li>)}
        </ol>
      }
      if (block.kind === 'blank') return <div key={i} className="slate-note-blank" data-end={block.end} />
      return <p key={i} className="slate-note-line" data-end={block.end}>{block.text}</p>
    })}
  </div>
}

/** A collapsed note: its first line and what is folded away; a click opens it. */
function Summary({ note, readOnly, stop, onOpen }: {
  note: Note; readOnly: boolean; stop: ReturnType<typeof useStop>; onOpen: () => void
}) {
  const { first, hidden } = noteSummary(note)
  return <button {...stop} type="button" className="slate-note-summary" disabled={readOnly} aria-label={`Notiz aufklappen: ${first}`}
    onClick={onOpen}>
    <span className="slate-note-first">{first || 'Bilder'}</span>
    {hidden && <span className="slate-note-hidden">{hidden}</span>}
  </button>
}

export function NoteList({ editor, board, zone, pad, readOnly = false, compact = false }: {
  editor: Editor; board: string; zone: Zone; pad: string; readOnly?: boolean; compact?: boolean
}) {
  const notes = useValue('slate notes', () => getNotes(editor, pad), [editor, pad])
  const drop = useValue('slate notes drop', () => {
    const target = notesDropTarget(editor).get()
    return target?.zone === zone ? target : null
  }, [editor, zone])
  const canAttach = useAttachableSelection(editor)
  const [draftId, setDraftId] = useState(newNoteId)
  const [error, setError] = useState('')
  /** HTML drag over the list: a note id, `null` for a new note. */
  const [fileOver, setFileOver] = useState<string | null | undefined>()
  const list = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const over = drop ? drop.note : fileOver

  // Follows new notes at the end (also those an agent adds) while the list is scrolled to the bottom.
  useLayoutEffect(() => {
    const element = list.current
    if (element && pinned.current) element.scrollTop = element.scrollHeight
  }, [notes.length])

  // In the card the list scrolls itself; the canvas must not pan while the wheel turns over it.
  useEffect(() => {
    const element = list.current
    if (!element || !compact) return
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || element.scrollHeight <= element.clientHeight + 1) return
      event.stopPropagation()
    }
    element.addEventListener('wheel', onWheel, { passive: true })
    return () => element.removeEventListener('wheel', onWheel)
  }, [compact])

  useEffect(() => {
    if (!error) return
    const timeout = setTimeout(() => setError(''), 6000)
    return () => clearTimeout(timeout)
  }, [error])

  // Native listeners: tldraw's container swallows drag events outside the canvas before React
  // would see them (it re-sends them to the canvas).
  const live = useRef({ editor, board, pad })
  live.current = { editor, board, pad }
  useEffect(() => {
    const element = list.current
    if (!element || readOnly) return
    const noteAt = (event: DragEvent) => {
      const found = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-note-id]:not([data-draft])') : null
      return found?.dataset.noteId ?? null
    }
    const over = (event: DragEvent) => {
      if (!event.dataTransfer || !accepts(event.dataTransfer)) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect = 'copy'
      setFileOver(noteAt(event))
    }
    const leave = (event: DragEvent) => {
      if (!(event.relatedTarget instanceof Node && element.contains(event.relatedTarget))) setFileOver(undefined)
    }
    const drop = (event: DragEvent) => {
      if (!event.dataTransfer || !accepts(event.dataTransfer)) return
      event.preventDefault()
      event.stopPropagation()
      const note = noteAt(event)
      const { editor: current, board: target, pad: into } = live.current
      setFileOver(undefined)
      setError('')
      droppedImages(target, event.dataTransfer)
        .then((images) => attachToNote(current, note && getNotes(current, into).some((entry) => entry.id === note) ? note : undefined, images, into))
        .catch((problem: unknown) => setError(message(problem)))
    }
    element.addEventListener('dragover', over)
    element.addEventListener('dragleave', leave)
    element.addEventListener('drop', drop)
    return () => {
      element.removeEventListener('dragover', over)
      element.removeEventListener('dragleave', leave)
      element.removeEventListener('drop', drop)
    }
  }, [readOnly])

  const draft: Note = { id: draftId, text: '', images: [], at: 0, ...(pad !== MAIN_PAD ? { pad } : {}) }
  // One array, so the empty note keeps its element (and focus) when typing turns it into a note.
  const items: ReactElement[] = [...notes, draft].map((note) => <NoteItem key={note.id} editor={editor} board={board} note={note}
    draft={note === draft} over={over === note.id} readOnly={readOnly} canAttach={canAttach}
    onCreate={() => setDraftId(newNoteId())} onError={setError} />)

  return <div className="slate-notes-wrap" data-compact={compact || undefined}>
    <div ref={list} className="slate-notes-list" data-notes-drop={zone} data-over-new={over === null || undefined}
      onScroll={(event) => {
        const element = event.currentTarget
        pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 40
      }}>
      {readOnly ? items.slice(0, -1) : items}
      {!notes.length && <p className="slate-notes-hint">
        Ideen festhalten, Bilder einfügen (⌘V) oder eine Auswahl vom Canvas hierher ziehen – sie hängt sich als Bild an.
      </p>}
      {over === null && <p className="slate-notes-drop" aria-live="polite">Loslassen: als neue Notiz anhängen</p>}
    </div>
    {error && <p className="slate-notes-error" role="alert">{error}</p>}
  </div>
}
