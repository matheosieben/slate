import { useEffect, useState, type ReactNode } from 'react'
import { useEditor, useToasts, useValue, type TLShape } from 'tldraw'
import { brandId } from '../../shared/brand'
import { DEFAULT_AREA_NAME, focusArea, isArea } from '../areas/model'
import { tidyArea, tidySummary } from '../areas/tidy'
import { boardKitName, updateBrandKit, useBrandKit } from '../brand/store'
import { extractImagePalette } from '../brand/extract'
import { cutoutImage, cutoutWithAi } from '../cutout'
import { usePipelineBoard } from '../pipeline/boardContext'
import { isNode, sourceType } from '../pipeline/model'
import { generatorFor, reveal } from '../pipeline/results'
import { openAdaptAgent, openReviewAgent } from '../adapt/open'
import { openEffectStudio } from '../effects/actions'
import { Icon, type IconName } from './Icon'
import { useStableValue } from './useStableValue'

function imageSrc(editor: ReturnType<typeof useEditor>, shape: TLShape) {
  if (shape.type !== 'image' || !shape.props.assetId) return
  const asset = editor.getAsset(shape.props.assetId)
  return asset?.type === 'image' ? asset.props : undefined
}

type OpenMenu = 'cutout' | 'adapt' | 'note' | null

/**
 * Brand-work actions under the selection: images become references, annotated notes, palettes,
 * effect studios or kit assets; drafts get Creative-Director reviews (optionally side-by-side
 * against selected benchmark reference images) or become reusable HTML blocks.
 */
export function SelectionActions() {
  const editor = useEditor()
  const board = usePipelineBoard()
  const { kit } = useBrandKit(editor)
  const { addToast } = useToasts()
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState<OpenMenu>(null)
  const [noteDraft, setNoteDraft] = useState('')
  const [divDraft, setDivDraft] = useState('')

  // Content depends on the selection only; the position follows the camera in `SelectionAnchor`,
  // so panning and zooming re-render the small anchor, not the whole action bar.
  const state = useStableValue('slate selection actions', () => {
    if (editor.getIsReadonly() || !editor.isIn('select.idle')) return
    const shapes = editor.getSelectedShapes()
    if (!shapes.length || shapes.some((shape) => isNode(shape) || shape.isLocked)) return

    if (shapes.length === 1 && isArea(shapes[0])) {
      const name = shapes[0].props.name.trim() || DEFAULT_AREA_NAME
      return { ids: [shapes[0].id], type: 'area' as const, name }
    }
    const hasDraft = shapes.some((shape) => shape.type === 'html' || (shape.type === 'frame' && !isArea(shape)))
    const onlyDraftAndImages = shapes.every((shape) =>
      shape.type === 'html' || (shape.type === 'frame' && !isArea(shape)) || shape.type === 'image',
    )
    if (hasDraft && onlyDraftAndImages) {
      const hasImages = shapes.some((shape) => shape.type === 'image')
      return {
        ids: shapes.map((shape) => shape.id),
        type: hasImages ? 'benchmark-review' as const : 'draft' as const,
        name: '',
      }
    }
    const types = new Set(shapes.map((shape) => sourceType(editor, shape)))
    if (types.has(undefined)) return
    // Mixed image + text selection (e.g. reference image + quick note) goes straight to Adaptieren / Referenz!
    const kind = types.size === 1 ? ([...types][0] as 'image' | 'text') : 'mixed' as const
    return { ids: shapes.map((shape) => shape.id), type: kind, name: '' }
  }, [editor])

  const selectionKey = state?.ids.join(',')
  useEffect(() => setMenu(null), [selectionKey])
  if (!state) return null

  const images = state.type === 'image'
  const mixed = state.type === 'mixed'
  const areaSelected = state.type === 'area'
  const draftSelected = state.type === 'draft'
  const benchmarkReview = state.type === 'benchmark-review'
  const single = state.ids.length === 1
  const firstShape = editor.getShape(state.ids[0])
  const singleHtml = draftSelected && single && firstShape?.type === 'html'
  const singleImageNote = images && single && typeof firstShape?.meta?.note === 'string' ? firstShape.meta.note.trim() : ''
  const singleImageDiv = images && single && typeof firstShape?.meta?.division === 'string' ? firstShape.meta.division : ''
  const singleSvg = images && single && (() => {
    const asset = firstShape ? imageSrc(editor, firstShape) : undefined
    return Boolean(asset && (asset.mimeType === 'image/svg+xml' || /\.svg($|\?)/i.test(asset.src ?? '')))
  })()

  function openNoteEditor() {
    if (menu === 'note') return setMenu(null)
    setNoteDraft(singleImageNote)
    setDivDraft(singleImageDiv)
    setMenu('note')
  }

  function saveImageNote() {
    const shape = editor.getShape(state!.ids[0])
    if (!shape) return
    const nextMeta = { ...shape.meta } as Record<string, unknown>
    const cleanNote = noteDraft.trim()
    if (cleanNote) nextMeta.note = cleanNote
    else delete nextMeta.note
    if (divDraft) nextMeta.division = divDraft
    else delete nextMeta.division
    editor.markHistoryStoppingPoint('Referenz-Notiz')
    editor.updateShape({ id: shape.id, type: shape.type, meta: nextMeta as TLShape['meta'] })
    setMenu(null)
    addToast({ title: cleanNote || divDraft ? 'Referenz-Notiz gespeichert' : 'Notiz entfernt', severity: 'success' })
  }

  async function cutout(method: 'local' | 'ai') {
    setMenu(null)
    const id = state!.ids[0]
    if (method === 'ai') {
      try {
        const { card } = cutoutWithAi(editor, board, id)
        reveal(editor, [id, card])
        addToast({ title: 'Freistellen mit KI läuft', description: 'Die Karte rechts generiert eine freigestellte Fassung (GPT Image, ca. 1 Min.).', severity: 'info' })
      } catch (error) {
        addToast({ title: 'Freistellen fehlgeschlagen', description: error instanceof Error ? error.message : String(error), severity: 'error' })
      }
      return
    }
    setBusy(true)
    try {
      const result = await cutoutImage(editor, board, id)
      addToast({ title: 'Hintergrund entfernt', description: `${Math.round(result.removed * 100)} % entfernt (Hintergrund ${result.background}). Rückgängig mit ⌘Z.`, severity: 'success' })
    } catch (error) {
      addToast({ title: 'Hintergrund nicht entfernt', description: error instanceof Error ? error.message : String(error), severity: 'warning' })
    } finally {
      setBusy(false)
    }
  }

  async function toPalette() {
    const shape = editor.getShape(state!.ids[0])
    if (!shape) return
    setBusy(true)
    try {
      await extractImagePalette(editor, shape)
    } catch (error) {
      addToast({ title: 'Farben extrahieren fehlgeschlagen', description: error instanceof Error ? error.message : String(error), severity: 'error' })
    } finally {
      setBusy(false)
    }
  }

  async function toKit(role: 'logo' | 'reference') {
    const kitName = boardKitName(editor)
    const entries = state!.ids.flatMap((id) => {
      const shape = editor.getShape(id)
      const image = shape && imageSrc(editor, shape)
      if (!image?.src) return []
      const note = typeof shape?.meta?.note === 'string' ? shape.meta.note.trim() : ''
      const division = typeof shape?.meta?.division === 'string' ? shape.meta.division.trim() : ''
      return [{ name: image.name || 'Bild', src: image.src, w: image.w, h: image.h, ...(note ? { note } : {}), ...(division ? { division } : {}) }]
    })
    if (!entries.length) return
    try {
      await updateBrandKit(kitName, (current) => {
        const taken = current.assets.map(({ id }) => id)
        const fresh = entries.filter((entry) => !current.assets.some((asset) => asset.src === entry.src)).map((entry) => {
          const id = brandId(entry.name.replace(/\.[a-z0-9]+$/i, ''), taken)
          taken.push(id)
          return { id, ...entry, role }
        })
        return { ...current, assets: [...current.assets, ...fresh] }
      })
      addToast({ title: role === 'logo' ? 'Als Logo gespeichert' : 'Als Referenz gespeichert', description: 'Im Marken-Kit unter „Logos & Referenzen“.', severity: 'success' })
    } catch (error) {
      addToast({ title: 'Speichern fehlgeschlagen', description: error instanceof Error ? error.message : String(error), severity: 'error' })
    }
  }

  async function toBlock() {
    if (!singleHtml || firstShape?.type !== 'html') return
    const kitName = boardKitName(editor)
    const { src, title, w, h } = firstShape.props
    if (!src) return
    const name = title?.trim() || 'HTML-Baustein'
    const division = typeof firstShape.meta?.division === 'string' ? firstShape.meta.division : undefined
    const note = typeof firstShape.meta?.note === 'string' ? firstShape.meta.note.trim() : undefined
    try {
      await updateBrandKit(kitName, (current) => {
        const existing = current.blocks ?? []
        if (existing.some((b) => b.src === src)) return current
        const id = brandId(name, existing.map((b) => b.id))
        return { ...current, blocks: [...existing, { id, name, src, w: Math.round(w), h: Math.round(h), ...(division ? { division } : {}), ...(note ? { note } : {}) }] }
      })
      addToast({ title: 'Als Baustein gespeichert', description: `„${name}“ liegt jetzt im Marken-Kit unter Bausteine.`, severity: 'success' })
    } catch (error) {
      addToast({ title: 'Speichern fehlgeschlagen', description: error instanceof Error ? error.message : String(error), severity: 'error' })
    }
  }

  function adapt(mode: 'adapt' | 'ui-study' = 'adapt') {
    setMenu(null)
    try {
      openAdaptAgent(editor, state!.ids, { mode })
    } catch (error) {
      addToast({ title: mode === 'ui-study' ? 'UI studieren' : 'Adaptieren', description: error instanceof Error ? error.message : String(error), severity: 'error' })
    }
  }

  function reviewDraft() {
    try {
      openReviewAgent(editor, state!.ids)
    } catch (error) {
      addToast({ title: 'Entwurf prüfen', description: error instanceof Error ? error.message : String(error), severity: 'error' })
    }
  }

  function runTidyArea() {
    try {
      const id = state!.ids[0]
      const result = tidyArea(editor, id)
      focusArea(editor, id)
      addToast({ ...tidySummary(result), severity: 'success' })
    } catch (error) {
      addToast({ title: 'Aufräumen fehlgeschlagen', description: error instanceof Error ? error.message : String(error), severity: 'error' })
    }
  }

  const actions: { icon: IconName; label: string; tooltip: string; run: () => void; disabled?: boolean; active?: boolean }[] = areaSelected ? [
    { icon: 'brush', label: 'Bereich aufräumen', tooltip: `Karten, verbundene Bilder und Entwürfe in „${state.name}“ übersichtlich ordnen`, run: runTidyArea },
    { icon: 'eye', label: 'Prüfen', tooltip: 'Creative-Director-Review für diesen Bereich starten (Skill slate-review)', run: reviewDraft },
  ] : benchmarkReview ? [
    { icon: 'eye', label: 'Gegen Referenz prüfen', tooltip: 'Entwurf hart Seite an Seite gegen die ausgewählte Benchmark-Referenz prüfen (Skill slate-review)', run: reviewDraft },
  ] : draftSelected ? [
    { icon: 'eye', label: 'Prüfen', tooltip: 'Creative-Director-Review gegen Motto®-/PRODUX-/Uxerflow-Maßstab starten (Skill slate-review)', run: reviewDraft },
    ...(singleHtml ? [{ icon: 'layers' as const, label: 'Als Baustein', tooltip: 'Diesen HTML-Entwurf als wiederverwendbaren Baustein im Marken-Kit speichern', run: () => void toBlock() }] : []),
  ] : mixed ? [
    { icon: 'sparkles', label: 'Als Referenz', tooltip: 'Neue „Bild generieren“-Karte mit diesen Bildern & Texten', run: () => generatorFor(editor, state.ids) },
    { icon: 'chat', label: 'Adaptieren', tooltip: 'Für deine Marke adaptieren oder UI-Design studieren', run: () => setMenu(menu === 'adapt' ? null : 'adapt'), active: menu === 'adapt' },
  ] : images ? [
    { icon: 'sparkles', label: 'Als Referenz', tooltip: 'Neue „Bild generieren“-Karte mit diesem Bild als Referenz', run: () => generatorFor(editor, state.ids) },
    { icon: 'chat', label: 'Adaptieren', tooltip: 'Für deine Marke adaptieren (slate-adapt) oder UI studieren (extract-taste)', run: () => setMenu(menu === 'adapt' ? null : 'adapt'), active: menu === 'adapt' },
    ...(single ? [{ icon: 'note' as const, label: singleImageNote ? 'Notiz ·' : 'Notiz', tooltip: singleImageNote ? `Referenz-Notiz: ${singleImageNote}` : 'Notiz & Sparte direkt am Bild speichern („Was gefällt mir?“)', run: openNoteEditor, active: menu === 'note' || Boolean(singleImageNote || singleImageDiv) }] : []),
    ...(single ? [{ icon: 'sliders' as const, label: 'Effekt', tooltip: 'Effekt-Studio öffnen – Farblook, Dither, Edge-ASCII, Offset-Layer, Motion Blur & Filmkorn', run: () => {
      try { openEffectStudio(editor, state.ids[0]) } catch (error) {
        addToast({ title: 'Effekt-Studio', description: error instanceof Error ? error.message : String(error), severity: 'error' })
      }
    } }] : []),
    { icon: 'palette', label: 'Farben', tooltip: 'Farbpalette aus dem Bild ins Marken-Kit übernehmen', run: () => void toPalette(), disabled: busy || state.ids.length !== 1 },
    { icon: 'style', label: 'Ins Marken-Kit', tooltip: 'Als Referenzbild (inkl. Notiz & Sparte) im Marken-Kit speichern', run: () => void toKit('reference') },
    { icon: 'slate', label: 'Als Logo', tooltip: 'Als Logo im Marken-Kit speichern', run: () => void toKit('logo') },
    ...(!singleSvg ? [{ icon: 'scissors' as const, label: 'Freistellen', tooltip: 'Hintergrund entfernen – lokal oder mit KI', run: () => setMenu(menu === 'cutout' ? null : 'cutout'), disabled: busy || !single, active: menu === 'cutout' }] : []),
  ] : [
    { icon: 'sparkles', label: 'Als Prompt', tooltip: 'Neue „Bild generieren“-Karte mit diesem Text als Prompt', run: () => generatorFor(editor, state.ids) },
  ]

  return <SelectionAnchor wide={state.type === 'image'}>
    {actions.map((action) => <button key={action.label} type="button" data-tooltip={action.tooltip} disabled={action.disabled}
      data-active={action.active || undefined}
      onClick={action.run}><Icon name={action.icon} size={14} /><span>{action.label}</span></button>)}

    {menu === 'adapt' && <div className="slate-selection-menu" role="menu">
      <button type="button" role="menuitem" onClick={() => adapt('adapt')}>
        <Icon name="chat" size={14} /><span><b>Für {kit?.name || 'Marke'} adaptieren</b><small>Referenz zerlegen · Sparte, 3 Motiv-Optionen & Produktionsroute (slate-adapt)</small></span>
      </button>
      <button type="button" role="menuitem" onClick={() => adapt('ui-study')}>
        <Icon name="inspect" size={14} /><span><b>UI & Komponenten studieren</b><small>ibelick-Stil (extract-taste): Typo-Skala, Abstände & echte HTML/CSS-Komponenten</small></span>
      </button>
    </div>}

    {menu === 'note' && <div className="slate-selection-menu slate-note-popover" role="dialog" aria-label="Referenz-Notiz"
      onPointerDown={(event) => event.stopPropagation()}>
      <textarea rows={2} autoFocus value={noteDraft}
        placeholder="Was gefällt dir an dieser Referenz? (z. B. Hintergrund + ASCII-Effekt für die Premium-Linie)"
        onChange={(event) => setNoteDraft(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') { event.preventDefault(); setMenu(null) }
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); saveImageNote() }
        }} />
      {(kit?.divisions?.length ?? 0) > 0 && <div className="slate-note-divisions">
        <button type="button" data-active={!divDraft || undefined} onClick={() => setDivDraft('')}>Keine Sparte</button>
        {(kit?.divisions ?? []).map((d) => <button key={d.id} type="button" data-active={divDraft === d.id || undefined}
          onClick={() => setDivDraft(d.id)}><i style={{ background: d.accent }} />{d.name}</button>)}
      </div>}
      <div className="slate-note-actions">
        <button type="button" className="slate-note-cancel" onClick={() => setMenu(null)}>Abbrechen</button>
        <button type="button" className="slate-note-save" onClick={saveImageNote}>Speichern</button>
      </div>
    </div>}

    {menu === 'cutout' && <div className="slate-selection-menu" role="menu">
      <button type="button" role="menuitem" onClick={() => void cutout('local')}>
        <Icon name="scissors" size={14} /><span><b>Einfarbigen Hintergrund entfernen</b><small>Lokal und kostenlos – für Logos, Marken, Produktfotos auf Fläche</small></span>
      </button>
      <button type="button" role="menuitem" onClick={() => void cutout('ai')}>
        <Icon name="sparkles" size={14} /><span><b>Mit KI freistellen</b><small>GPT Image über dein ChatGPT-Abo – für komplexe Hintergründe, ca. 1 Min.</small></span>
      </button>
    </div>}
  </SelectionAnchor>
}

/** Positions the action bar under the selection; the only part that follows the camera. */
function SelectionAnchor({ wide, children }: { wide: boolean; children: ReactNode }) {
  const editor = useEditor()
  const position = useValue('slate selection actions position', () => {
    const bounds = editor.getSelectionScreenBounds()
    if (!bounds) return
    const viewport = editor.getViewportScreenBounds()
    const half = wide ? Math.min(340, viewport.w / 2 - 16) : 160
    return {
      x: Math.max(half, Math.min(viewport.w - half, bounds.midX - viewport.x)),
      y: Math.max(76, Math.min(viewport.h - 84, bounds.maxY - viewport.y + 34)),
    }
  }, [editor, wide])
  if (!position) return null
  return <div className="slate-selection-actions" role="toolbar" aria-label="Aktionen für die Auswahl"
    style={{ left: position.x, top: position.y }}>{children}</div>
}
