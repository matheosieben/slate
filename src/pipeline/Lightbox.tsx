import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useEditor, useToasts, useValue } from 'tldraw'
import { brandId } from '../../shared/brand'
import type { PipelineImage } from '../../shared/pipeline'
import { boardKitName, updateBrandKit } from '../brand/store'
import { openEffectStudio } from '../effects/actions'
import { Icon } from '../ui/Icon'
import { lightbox } from './lightboxState'
import { usePipelineBoard } from './boardContext'
import { isNode, shownRunIndex, type PipelineNode } from './model'
import { pipelinePointer } from './PointingPort'
import { thumbSrc } from '../assets'
import { developResult, placeResults, rerunWithBrief, type ChainMode } from './results'

const date = (at: number) => at ? new Date(at).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : 'Früherer Lauf'

/** Large view of a card's shown results with Side-by-Side comparison, editable brief, brand promotion & chain actions. */
export function Lightbox() {
  const editor = useEditor()
  const state = lightbox(editor)
  const open = useValue('pipeline lightbox', () => state.get(), [state])
  const node = useValue('pipeline lightbox node', () => {
    const current = state.get()
    const shape = current ? editor.getShape(current.nodeId) : undefined
    return isNode(shape) ? shape : undefined
  }, [editor, state])
  if (!open || !node) return null
  return createPortal(<LightboxDialog key={`${node.id}`} node={node} index={open.index} />, editor.getContainer())
}

function LightboxDialog({ node, index: wanted }: { node: PipelineNode; index: number }) {
  const editor = useEditor()
  const board = usePipelineBoard()
  const { addToast } = useToasts()
  const state = lightbox(editor)
  const dialog = useRef<HTMLDivElement>(null)
  const [text, setText] = useState('')
  const [promptOpen, setPromptOpen] = useState(false)
  const [promptTab, setPromptTab] = useState<'user' | 'brief'>('user')
  const [editingBrief, setEditingBrief] = useState(false)
  const [briefDraft, setBriefDraft] = useState('')
  const [savingBrand, setSavingBrand] = useState(false)

  const run = node.props.runs[shownRunIndex(node.props)]
  const images = run?.images ?? []
  const count = images.length
  const hasEngineComparison = count >= 2 && images.some((item) => Boolean(item.label))
  const [compareView, setCompareView] = useState(hasEngineComparison)
  const index = Math.max(0, Math.min(wanted, count - 1))
  const image = images[index]
  const rawBrief = run?.brief?.[index] ?? run?.brief?.[0]
  const briefText = rawBrief?.replace(/^\[(?:GPT Image|Nano Banana 3)\]\s*/, '')
  const activeTab = briefText && promptTab === 'brief' ? 'brief' : 'user'
  const close = () => state.set(null)
  const selectIndex = (next: number) => state.set({ nodeId: node.id, index: Math.max(0, Math.min(next, count - 1)) })
  const go = (step: number) => selectIndex((index + step + count) % count)

  useEffect(() => { dialog.current?.focus() }, [])
  useEffect(() => {
    function key(event: KeyboardEvent) {
      const typing = event.target instanceof HTMLElement && !!event.target.closest('input, textarea')
      if (event.key === 'Escape') close()
      else if (!typing && event.key === 'ArrowLeft' && count > 1) go(-1)
      else if (!typing && event.key === 'ArrowRight' && count > 1) go(1)
      else if (typing) return
      // Keep tldraw's shortcuts (tools, delete …) away from the canvas while the lightbox is open.
      event.stopPropagation()
      if (['Escape', 'ArrowLeft', 'ArrowRight'].includes(event.key)) event.preventDefault()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })

  if (!run || !image) return null

  function act(mode: ChainMode, change = '') {
    try {
      developResult(editor, board, node, image, mode, change)
      close()
    } catch (error) {
      pipelinePointer(editor).set({ error: error instanceof Error ? error.message : String(error) })
    }
  }

  async function promoteToBrand(target: PipelineImage) {
    if (savingBrand) return
    setSavingBrand(true)
    const kitName = boardKitName(editor)
    const role = run.mode === 'svg' ? 'logo' as const : 'reference' as const
    const division = node.props.division || undefined
    const labelBase = (run.prompt || 'Ergebnis').replace(/\s+/g, ' ').trim().slice(0, 48)
    const name = target.label ? `${labelBase} (${target.label})` : labelBase
    const note = [run.prompt?.trim(), target.label ? `Engine: ${target.label}` : ''].filter(Boolean).join(' · ').slice(0, 500)
    const tags = [division, target.label, run.mode === 'svg' ? 'logo' : 'visual'].filter((t): t is string => Boolean(t))
    try {
      await updateBrandKit(kitName, (current) => {
        if (current.assets.some((a) => a.src === target.src)) return current
        const id = brandId(name, current.assets.map((a) => a.id))
        return {
          ...current,
          assets: [...current.assets, {
            id, name, src: target.src, w: target.w, h: target.h, role,
            ...(note ? { note } : {}),
            ...(tags.length ? { tags } : {}),
            ...(division ? { division } : {}),
          }],
        }
      })
      addToast({
        title: role === 'logo' ? 'Gewinner als Logo ins Marken-Kit übernommen' : 'Gewinner ins Marken-Kit übernommen',
        description: `${name}${division ? ` · Sparte ${division}` : ''}`,
        severity: 'success',
      })
    } catch (error) {
      addToast({ title: 'Speichern fehlgeschlagen', description: error instanceof Error ? error.message : String(error), severity: 'error' })
    } finally {
      setSavingBrand(false)
    }
  }

  function sendToEffectStudio() {
    editor.markHistoryStoppingPoint('Ergebnis ins Effekt-Studio')
    const ids = placeResults(editor, node, [image], run.prompt)
    if (ids.length) {
      try {
        openEffectStudio(editor, ids[0], node.props.division === 'executive-ai' ? 'executive-offset' : node.props.division === 'ai-advisory' ? 'advisory-dither' : undefined)
      } catch { /* Placed image remains selected */ }
    }
    close()
  }

  return <div ref={dialog} className="pipeline-lightbox" role="dialog" aria-modal="true" aria-label="Ergebnis ansehen" tabIndex={-1}
    onPointerDown={(event) => event.stopPropagation()} onWheel={(event) => event.stopPropagation()}>
    <div className="pipeline-lightbox-backdrop" onClick={close} />
    <header className="pipeline-lightbox-header">
      <span>{compareView && count > 1 ? `Vergleich · ${count} Varianten (Aktiv: #${index + 1}${image.label ? ` · ${image.label}` : ''})` : `Ergebnis ${index + 1} von ${count}${image.label ? ` · ${image.label}` : ''}`}</span>
      <span className="pipeline-lightbox-date">{date(run.at)}</span>
      {count > 1 && <button type="button" className="pipeline-lightbox-mode" aria-pressed={compareView}
        data-tooltip={compareView ? 'Zur Einzelansicht wechseln' : 'Alle Varianten Seite an Seite vergleichen'}
        onClick={() => setCompareView((v) => !v)}>
        <Icon name="grid" size={14} />{compareView ? 'Einzelansicht' : 'Vergleich'}
      </button>}
      <a className="pipeline-lightbox-icon" href={image.src} target="_blank" rel="noreferrer" aria-label="Original in neuem Tab öffnen"
        data-tooltip="Original öffnen"><Icon name="arrow" size={16} /></a>
      <button type="button" className="pipeline-lightbox-icon" aria-label="Schließen" data-tooltip="Schließen  Esc" onClick={close}>
        <Icon name="close" size={16} />
      </button>
    </header>
    {compareView && count > 1 ? <div className="pipeline-lightbox-compare" onClick={(event) => { if (event.target === event.currentTarget) close() }}>
      {images.map((item, i) => <figure key={item.src} className="pipeline-lightbox-tile" data-active={i === index || undefined}
        onClick={() => selectIndex(i)}>
        <div className="pipeline-lightbox-tile-head">
          <span>#{i + 1}{item.label ? ` · ${item.label}` : ''}</span>
          {i === index && <em>Ausgewählt</em>}
        </div>
        <img src={thumbSrc(item.src, 512)} alt={`Ergebnis ${i + 1}`} draggable={false} />
      </figure>)}
    </div> : <figure className="pipeline-lightbox-stage" onClick={(event) => { if (event.target === event.currentTarget) close() }}>
      <img src={image.src} alt={`Ergebnis ${index + 1}`} draggable={false} />
    </figure>}
    {count > 1 && !compareView && <>
      <button type="button" className="pipeline-lightbox-nav" data-side="prev" aria-label="Vorheriges Ergebnis" onClick={() => go(-1)}>
        <Icon name="chevronRight" size={18} className="pipeline-flip" />
      </button>
      <button type="button" className="pipeline-lightbox-nav" data-side="next" aria-label="Nächstes Ergebnis" onClick={() => go(1)}>
        <Icon name="chevronRight" size={18} />
      </button>
    </>}
    <footer className="pipeline-lightbox-panel">
      <div className="pipeline-lightbox-prompt-head">
        <span className="pipeline-lightbox-label">{activeTab === 'brief' ? (run.mode === 'svg' ? 'Designnotizen' : 'Briefing ans Bildmodell') : 'Dein Prompt'}</span>
        {briefText && <div className="pipeline-lightbox-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={activeTab === 'user'}
            onClick={() => { setPromptTab('user'); setEditingBrief(false); setPromptOpen(true) }}>Prompt</button>
          <button type="button" role="tab" aria-selected={activeTab === 'brief'}
            onClick={() => { setPromptTab('brief'); setPromptOpen(true) }}>{run.mode === 'svg' ? 'Notizen' : 'Briefing'}</button>
          {activeTab === 'brief' && run.mode === 'image' && !editingBrief && <button type="button"
            data-tooltip="Englisches Briefing direkt bearbeiten & im Direkt-Modus neu generieren"
            onClick={() => { setBriefDraft(briefText); setEditingBrief(true); setPromptOpen(true) }}>Bearbeiten</button>}
        </div>}
      </div>
      {editingBrief && activeTab === 'brief' ? <form className="pipeline-lightbox-brief-edit" onSubmit={(event) => {
        event.preventDefault()
        if (!briefDraft.trim()) return
        try {
          rerunWithBrief(editor, board, node, briefDraft)
          close()
        } catch (error) {
          pipelinePointer(editor).set({ error: error instanceof Error ? error.message : String(error) })
        }
      }}>
        <textarea value={briefDraft} rows={5} onChange={(event) => setBriefDraft(event.currentTarget.value)}
          aria-label="Briefing bearbeiten" />
        <div className="pipeline-lightbox-brief-actions">
          <button type="button" className="pipeline-lightbox-button" onClick={() => setEditingBrief(false)}>Abbrechen</button>
          <button type="submit" className="pipeline-lightbox-button" data-primary disabled={!briefDraft.trim()}>
            <Icon name="playFilled" size={12} />Direkt mit diesem Brief generieren
          </button>
        </div>
      </form> : <button type="button" className="pipeline-lightbox-prompt" data-open={promptOpen || undefined} aria-expanded={promptOpen}
        onClick={() => setPromptOpen(!promptOpen)} data-tooltip={promptOpen ? 'Einklappen' : 'Komplett anzeigen'}>
        <span className="pipeline-lightbox-prompt-text">{(activeTab === 'brief' ? briefText : run.prompt) || '–'}</span>
      </button>}
      <form className="pipeline-refine pipeline-lightbox-refine" onSubmit={(event) => {
        event.preventDefault()
        if (text.trim()) act('refine', text)
      }}>
        <input value={text} onChange={(event) => setText(event.currentTarget.value)} aria-label="Änderung beschreiben"
          placeholder="Was soll sich ändern? z. B. „goldener, weniger Details“" maxLength={2000} />
        <button type="submit" disabled={!text.trim()} aria-label="Geänderte Fassung generieren" data-tooltip="Geänderte Fassung generieren  ↩">
          <Icon name="send" size={14} />
        </button>
      </form>
      <div className="pipeline-lightbox-actions">
        <button type="button" className="pipeline-lightbox-button" data-primary onClick={() => act('develop')}
          data-tooltip="Neue Karte mit diesem Bild als Referenz 1 – Prompt selbst schreiben">
          <Icon name="forward" size={14} />Weiterentwickeln
        </button>
        <button type="button" className="pipeline-lightbox-button" onClick={() => act('variants')}
          data-tooltip="Neue Karte, die sofort Variationen dieses Bilds generiert">
          <Icon name="refresh" size={14} />Varianten
        </button>
        {run.mode === 'image' && <button type="button" className="pipeline-lightbox-button" onClick={sendToEffectStudio}
          data-tooltip="Bild platzieren & direkt im Effekt-Studio veredeln (Dither/ASCII/Motion Blur)">
          <Icon name="sliders" size={14} />Effekt-Studio
        </button>}
        <button type="button" className="pipeline-lightbox-button" disabled={savingBrand}
          onClick={() => void promoteToBrand(image)}
          data-tooltip="Ausgewählte Variante als freigegebenes Asset/Logo ins Brand Brain übernehmen">
          <Icon name="style" size={14} />Ins Marken-Kit
        </button>
        <button type="button" className="pipeline-lightbox-button" onClick={() => {
          editor.markHistoryStoppingPoint('Ergebnis platzieren')
          const ids = placeResults(editor, node, [image], run.prompt)
          if (ids.length) editor.select(...ids)
          close()
        }} data-tooltip="Rechts neben die Karte auf den Canvas legen">
          <Icon name="imagePlus" size={14} />Platzieren
        </button>
      </div>
    </footer>
  </div>
}
