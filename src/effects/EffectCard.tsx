import { useEffect, useMemo, useRef, useState } from 'react'
import { useToasts, useValue, type Editor } from 'tldraw'
import {
  EFFECT_GRADE_LABELS, EFFECT_GRADES, EFFECT_MASK_LABELS, EFFECT_MASKS,
  EFFECT_MODE_LABELS, EFFECT_MODES, EFFECT_PRESETS,
  type EffectGrade, type EffectMask, type EffectMode, type EffectParams,
} from '../../shared/effects'
import { useBrandKit } from '../brand/store'
import { usePipelineBoard } from '../pipeline/boardContext'
import type { PipelineNode } from '../pipeline/model'
import { useStop } from '../pipeline/stop'
import { Icon } from '../ui/Icon'
import { effectInputImage, effectParamsOf, embedEffectAsHtml, renderEffectCard, saveEffectPresetToBrand, updateEffectParams } from './actions'
import { loadEffectSource, renderEffect } from './engine'
import { buildEffectWebSnippet } from './exportSnippet'

const DEFAULT_SWATCHES = ['#010D3D', '#FF4D00', '#FFFFFF', '#F5F4ED', '#E6E7E0', '#564941', '#141312']

function Slider({ label, value, min, max, step = 1, unit = '', disabled, onChange }: {
  label: string; value: number; min: number; max: number; step?: number; unit?: string; disabled?: boolean; onChange: (n: number) => void
}) {
  return <label className="effect-slider">
    <span>{label}</span>
    <input type="range" min={min} max={max} step={step} value={value} disabled={disabled}
      onChange={(event) => onChange(Number(event.currentTarget.value))} />
    <em>{value}{unit}</em>
  </label>
}

export function EffectBody({ editor, node, readOnly }: { editor: Editor; node: PipelineNode; readOnly: boolean }) {
  const board = usePipelineBoard()
  const stop = useStop(editor)
  const { addToast } = useToasts()
  const { kit } = useBrandKit(editor)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [busy, setBusy] = useState(false)
  const [savingPreset, setSavingPreset] = useState(false)
  const [presetName, setPresetName] = useState('')
  const [error, setError] = useState('')
  const [tab, setTab] = useState<'style' | 'offset'>('style')

  const customPresets = kit?.effectPresets ?? []
  const params = effectParamsOf(node, customPresets)
  const input = useValue('effect input image', () => effectInputImage(editor, node.id), [editor, node.id])

  // Brand colours for 1-click ink/ground swatches (main palette + division accents, deduped).
  const swatches = useMemo(() => {
    const set = new Set<string>()
    for (const div of kit?.divisions ?? []) set.add(div.accent.toUpperCase())
    for (const col of kit?.palettes[0]?.colors ?? []) set.add(col.hex.toUpperCase())
    for (const hex of DEFAULT_SWATCHES) set.add(hex)
    return [...set].slice(0, 7)
  }, [kit])

  const patch = (next: Partial<EffectParams>) => {
    if (readOnly) return
    updateEffectParams(editor, node.id, next)
  }

  // Live preview render whenever source image or any parameter changes.
  useEffect(() => {
    let cancelled = false
    if (!input || !canvasRef.current) return
    setError('')
    void loadEffectSource(input.src).then((img) => {
      if (cancelled || !canvasRef.current) return
      renderEffect(img, canvasRef.current, params, 560)
    }, (err: unknown) => {
      if (!cancelled) setError(err instanceof Error ? err.message : String(err))
    })
    return () => { cancelled = true }
  }, [input, params])

  async function renderAndPlace(place: boolean) {
    setBusy(true)
    setError('')
    try {
      const result = await renderEffectCard(editor, board, node.id, { place })
      addToast({
        title: place ? 'Effekt gerendert & platziert' : 'Effekt aktualisiert',
        description: `${result.image.w} × ${result.image.h} px`,
        severity: 'success',
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setError(msg)
      addToast({ title: 'Effekt-Render fehlgeschlagen', description: msg, severity: 'error' })
    } finally {
      setBusy(false)
    }
  }

  async function embedHtml() {
    setBusy(true)
    setError('')
    try {
      const res = await embedEffectAsHtml(editor, board, node.id)
      addToast({ title: 'Live-Effekt als HTML eingebettet', description: `${res.title} (${res.w} × ${res.h})`, severity: 'success' })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setError(msg)
      addToast({ title: 'HTML-Einbettung fehlgeschlagen', description: msg, severity: 'error' })
    } finally {
      setBusy(false)
    }
  }

  async function commitPreset() {
    const clean = presetName.trim()
    if (!clean) return
    try {
      await saveEffectPresetToBrand(editor, node.id, clean)
      setSavingPreset(false)
      setPresetName('')
      addToast({ title: `Preset „${clean}“ gespeichert`, description: 'Im Marken-Kit & Effekt-Studio abrufbar.', severity: 'success' })
    } catch (err) {
      addToast({ title: 'Preset speichern fehlgeschlagen', description: err instanceof Error ? err.message : String(err), severity: 'error' })
    }
  }

  function copyWebSnippet() {
    const code = buildEffectWebSnippet(params, input?.src ?? '/assets/motif.png')
    void navigator.clipboard?.writeText(code).then(
      () => addToast({ title: 'Live-Web-Snippet kopiert', description: 'Zero-Dependency HTML/Canvas-Komponente für die Website in der Zwischenablage.', severity: 'success' }),
      () => addToast({ title: 'Kopieren fehlgeschlagen', severity: 'error' }),
    )
  }

  const allPresets = [...EFFECT_PRESETS, ...customPresets]
  const currentPresetValue = allPresets.some((p) => p.id === params.preset) ? params.preset : 'custom'

  return <>
    <header className="pipeline-card-header effect-header">
      <Icon name="sliders" size={14} />
      <span className="pipeline-title">Effekt-Studio</span>
      <label {...stop} className="pipeline-select effect-preset-select" data-tooltip="Marken-Effekt-Preset wählen">
        <select value={currentPresetValue} disabled={readOnly}
          aria-label="Effekt-Preset" onChange={(event) => {
            const val = event.currentTarget.value
            if (val !== 'custom') patch({ preset: val })
          }}>
          {EFFECT_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          {customPresets.length > 0 && <optgroup label="Marken-Presets">
            {customPresets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </optgroup>}
          <option value="custom">Eigene Einstellung</option>
        </select>
        <Icon name="chevron" size={12} className="pipeline-select-chevron" />
      </label>
      {!readOnly && <button {...stop} type="button" className="effect-save-btn" aria-label="Als Marken-Preset speichern"
        data-tooltip="Aktuellen Look als eigenes Preset im Marken-Kit speichern"
        onClick={() => setSavingPreset((open) => !open)}>
        <Icon name="plus" size={12} />
      </button>}
    </header>

    <div className="effect-body">
      {savingPreset && <div {...stop} className="effect-preset-bar">
        <input value={presetName} autoFocus placeholder="Preset-Name (z. B. Executive Säulen)"
          onChange={(event) => setPresetName(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void commitPreset()
            if (event.key === 'Escape') setSavingPreset(false)
          }} />
        <button type="button" disabled={!presetName.trim()} onClick={() => void commitPreset()}>Speichern</button>
      </div>}

      <div className="effect-preview" data-transparent={(params.composite === 'replace' && params.transparentBg) || undefined}>
        {input ? <canvas ref={canvasRef} /> : <span className="effect-empty">Bild oder Generator links verbinden</span>}
      </div>

      <div {...stop} className="effect-controls">
        <div className="pipeline-segmented effect-modes" role="radiogroup" aria-label="Effekt-Modus">
          {EFFECT_MODES.map((m: EffectMode) => <button key={m} type="button" role="radio"
            aria-checked={params.mode === m} disabled={readOnly}
            onClick={() => patch({ mode: m })}>{EFFECT_MODE_LABELS[m]}</button>)}
        </div>

        <div className="effect-row">
          <div className="pipeline-segmented effect-half" role="radiogroup" aria-label="Ebene">
            <button type="button" role="radio" aria-checked={params.composite === 'replace'} disabled={readOnly}
              data-tooltip="Nur Effekt-Raster (z. B. Dabir-Aquädukt auf Transparent/Weiß)"
              onClick={() => patch({ composite: 'replace' })}>Ersetzen</button>
            <button type="button" role="radio" aria-checked={params.composite === 'overlay'} disabled={readOnly}
              data-tooltip="Original/Farblook/Motion-Blur unten + versetztes Raster darüber (Mustang / Opacity)"
              onClick={() => patch({ composite: 'overlay' })}>Overlay</button>
          </div>
          <div className="pipeline-segmented effect-half" role="radiogroup" aria-label="Bereich">
            {EFFECT_MASKS.map((m: EffectMask) => <button key={m} type="button" role="radio"
              aria-checked={params.mask === m} disabled={readOnly}
              onClick={() => patch({ mask: m })}>{EFFECT_MASK_LABELS[m]}</button>)}
          </div>
        </div>

        <div className="effect-subtabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'style'} onClick={() => setTab('style')}>Raster & Farben</button>
          <button type="button" role="tab" aria-selected={tab === 'offset'} onClick={() => setTab('offset')}>Look · Motion · Korn</button>
        </div>

        {tab === 'style' ? <div className="effect-sliders">
          <Slider label="Raster" value={params.scale} min={2} max={20} unit=" px" disabled={readOnly} onChange={(scale) => patch({ scale })} />
          <Slider label="Kontrast" value={params.contrast} min={-50} max={100} disabled={readOnly} onChange={(contrast) => patch({ contrast })} />
          <Slider label="Dichte" value={params.threshold} min={-80} max={80} disabled={readOnly} onChange={(threshold) => patch({ threshold })} />
          {params.mode === 'ascii' && <label className="effect-charset">
            <span>Zeichen</span>
            <input value={params.charset} disabled={readOnly} maxLength={24} spellCheck={false}
              onChange={(event) => patch({ charset: event.currentTarget.value })} />
          </label>}
          <div className="effect-colors">
            <div className="effect-color-row">
              <span>Farbe</span>
              <div className="effect-swatches">
                {swatches.map((hex) => <button key={hex} type="button" className="effect-swatch"
                  style={{ background: hex }} data-active={params.fg.toUpperCase() === hex || undefined}
                  aria-label={`Rasterfarbe ${hex}`} data-tooltip={hex} disabled={readOnly}
                  onClick={() => patch({ fg: hex })} />)}
                <button type="button" className="effect-mini-btn" aria-pressed={params.invert} disabled={readOnly}
                  data-tooltip="Hell/Dunkel umkehren" onClick={() => patch({ invert: !params.invert })}>Inv</button>
              </div>
            </div>
            {params.composite === 'replace' && <div className="effect-color-row">
              <span>Grund</span>
              <div className="effect-swatches">
                <button type="button" className="effect-mini-btn" aria-pressed={params.transparentBg} disabled={readOnly}
                  data-tooltip="Transparenter Hintergrund (PNG mit Alpha)"
                  onClick={() => patch({ transparentBg: !params.transparentBg })}>Alpha</button>
                {!params.transparentBg && swatches.slice(0, 6).map((hex) => <button key={hex} type="button" className="effect-swatch"
                  style={{ background: hex }} data-active={params.bg.toUpperCase() === hex || undefined}
                  aria-label={`Grundfarbe ${hex}`} data-tooltip={hex} disabled={readOnly}
                  onClick={() => patch({ bg: hex })} />)}
              </div>
            </div>}
          </div>
        </div> : <div className="effect-sliders">
          <label className="effect-grade-row">
            <span>Farblook</span>
            <select value={params.grade} disabled={readOnly} aria-label="Farblook"
              onChange={(event) => {
                const grade = event.currentTarget.value as EffectGrade
                patch({ grade, gradeStrength: grade === 'none' ? 0 : Math.max(75, params.gradeStrength) })
              }}>
              {EFFECT_GRADES.map((g) => <option key={g} value={g}>{EFFECT_GRADE_LABELS[g]}</option>)}
            </select>
          </label>
          {params.grade !== 'none' && <Slider label="Look-Stärke" value={params.gradeStrength} min={0} max={100} unit=" %" disabled={readOnly}
            onChange={(gradeStrength) => patch({ gradeStrength })} />}
          <Slider label="Motion Blur" value={params.motionBlur} min={0} max={40} unit=" px" disabled={readOnly} onChange={(motionBlur) => patch({ motionBlur })} />
          <Slider label="Versatz X" value={params.offsetX} min={-40} max={40} unit=" px" disabled={readOnly} onChange={(offsetX) => patch({ offsetX })} />
          <Slider label="Versatz Y" value={params.offsetY} min={-40} max={40} unit=" px" disabled={readOnly} onChange={(offsetY) => patch({ offsetY })} />
          {(params.mode === 'stipple' || params.mode === 'bayer') && <Slider label="Streuung" value={params.scatter} min={0} max={100} unit=" %" disabled={readOnly}
            onChange={(scatter) => patch({ scatter })} />}
          <Slider label="Filmkorn" value={params.grain} min={0} max={100} disabled={readOnly} onChange={(grain) => patch({ grain })} />
        </div>}
      </div>

      {error && <p className="pipeline-status pipeline-error effect-error" role="alert" data-tooltip={error}>{error}</p>}

      {!readOnly && <footer {...stop} className="effect-footer">
        <button type="button" className="pipeline-discuss" disabled={!input}
          data-tooltip="Als Live-HTML/Canvas-Web-Komponente für die Website kopieren" onClick={copyWebSnippet}>
          <Icon name="copy" size={13} />
        </button>
        <button type="button" className="pipeline-discuss" disabled={!input || busy}
          data-tooltip="Live-Effekt als interaktive HTML-Karte direkt auf dem Canvas einbetten" onClick={() => void embedHtml()}>
          <Icon name="html" size={13} />
        </button>
        <button type="button" className="pipeline-discuss" disabled={!input || busy}
          data-tooltip="Hochauflösend in den Ausgang der Karte rendern (für weitere Karten)" onClick={() => void renderAndPlace(false)}>
          <Icon name="refresh" size={13} />
        </button>
        <button type="button" className="pipeline-run" disabled={!input || busy}
          data-tooltip="Hochauflösendes PNG rendern & rechts auf dem Canvas platzieren"
          onClick={() => void renderAndPlace(true)}>
          <Icon name={busy ? 'loader' : 'imagePlus'} size={12} className={busy ? 'pipeline-spin' : undefined} />
          {busy ? 'Rendert …' : 'Platzieren'}
        </button>
      </footer>}
    </div>
  </>
}
