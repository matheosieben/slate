import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { useEditor, useToasts, useValue } from 'tldraw'
import { thumbSrc } from '../assets'
import {
  ASPECTS, OUTPUT_MODES, type Aspect, type OutputMode,
} from '../../shared/pipeline'
import {
  brandId, brandTokensCss, FONT_FAMILIES, uniqueName, type BrandColor, type BrandKit, type BrandPalette, type BrandPreset, type FontFamily,
} from '../../shared/brand'
import { useBoardUi } from '../ui/boardContext'
import { tasteFrame } from '../taste/place'
import { placeImage } from '../images'
import { createNode, NODE_DEFS } from '../pipeline/model'
import { ColorPicker } from '../ui/ColorPicker'
import { SelectControl } from '../ui/Fields'
import { Icon, IconButton } from '../ui/Icon'
import { applyColor, dragColor, placePalette } from './actions'
import { AssetMetaEditor, BlocksAndSyncSection, DivisionsSection, IdentitySection, MotifsSection } from './BrandBrainSections'
import { recolorSvgShapes, svgImageAsset } from '../svgColor'
import { isLight, paletteRequest, type PaletteReveal } from './extract'
import { updateBrandKit, useBrandKit } from './store'

type Change = (kit: BrandKit) => BrandKit
const CLOSED_KEY = 'slate:brand-closed'

function readClosed(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? '[]')
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
  } catch {
    return []
  }
}

/** Collapsible section; collapsed sections are remembered per browser. */
function Group({ id, title, count, action, children, reveal }: {
  id: string; reveal?: object | null; title: string; count?: number; action?: ReactNode; children: ReactNode
}) {
  const [open, setOpenState] = useState(() => !readClosed().includes(id))
  const setOpen = (next: boolean) => {
    setOpenState(next)
    try {
      localStorage.setItem(CLOSED_KEY, JSON.stringify([...readClosed().filter((entry) => entry !== id), ...(next ? [] : [id])]))
    } catch { /* Storage may be disabled. */ }
  }
  useEffect(() => { if (reveal) setOpenState(true) }, [reveal])
  return <section className="slate-brand-group">
    <div className="slate-brand-group-title">
      <button type="button" className="slate-brand-disclosure" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="chevron" size={12} /><h3>{title}</h3>{count !== undefined && <span>{count}</span>}
      </button>
      {action}
    </div>
    {open && children}
  </section>
}

/** Text input that saves on blur/Enter, so typing does not write the kit on every key. */
function InlineText({ value, label, onCommit, multiline, placeholder, autoFocus }: {
  value: string; label: string; onCommit: (value: string) => void; multiline?: boolean; placeholder?: string; autoFocus?: boolean
}) {
  const [draft, setDraft] = useState<string>()
  const props = {
    'aria-label': label, value: draft ?? value, placeholder, spellCheck: false, autoFocus,
    onChange: (event: { currentTarget: { value: string } }) => setDraft(event.currentTarget.value),
    onBlur: () => { if (draft !== undefined && draft !== value) onCommit(draft.trim()); setDraft(undefined) },
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      event.stopPropagation()
      if (event.key === 'Escape') { setDraft(undefined); (event.currentTarget as HTMLElement).blur() }
      if (event.key === 'Enter' && (!multiline || event.metaKey || event.ctrlKey)) (event.currentTarget as HTMLElement).blur()
    },
  }
  return multiline ? <textarea className="slate-brand-text" rows={3} {...props} /> : <input className="slate-brand-text" {...props} />
}

/** A palette colour in edit mode: swatch (opens the picker), name, hex, remove. */
function ColorRow({ color, onEdit, onRemove }: {
  color: BrandColor; onEdit: (color: BrandColor) => void; onRemove: () => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  const [picking, setPicking] = useState(false)
  const startDrag = (event: DragEvent) => dragColor(event.dataTransfer, color.hex)
  return <div className="slate-brand-color-row">
    <button ref={button} type="button" className="slate-brand-swatch" style={{ background: color.hex }} aria-label="Farbe ändern"
      data-tooltip="Farbe ändern · Ziehen: auf eine Ebene anwenden" draggable onDragStart={startDrag} onClick={() => setPicking(!picking)} />
    <InlineText label="Farbname" value={color.name} placeholder="Name" onCommit={(name) => onEdit({ ...color, name })} />
    <span className="slate-brand-hex">{color.hex}</span>
    <IconButton icon="close" size={12} label="Farbe entfernen" onClick={onRemove} />
    {picking && button.current && <ColorPicker label={color.name || 'Markenfarbe'} value={color.hex} anchor={button.current}
      onChange={(hex) => onEdit({ ...color, hex })} onClose={() => setPicking(false)} />}
  </div>
}

/** One colour of a palette strip: click applies (or copies), drag drops it onto a layer. */
function StripColor({ color, onApply }: { color: BrandColor; onApply: () => void }) {
  return <button type="button" className="slate-palette-color" style={{ background: color.hex }} data-light={isLight(color.hex) || undefined}
    aria-label={`${color.name || color.hex} anwenden`} draggable onDragStart={(event) => dragColor(event.dataTransfer, color.hex)}
    data-tooltip={`${color.name ? `${color.name} · ` : ''}${color.hex}\nKlick: auf Auswahl anwenden oder kopieren · Ziehen: auf eine Ebene`}
    onClick={onApply}><span>{color.hex.slice(1)}</span></button>
}

function PaletteCard({ palette, primary, change, onApply, reveal }: {
  palette: BrandPalette; primary: boolean; change: (change: Change) => void; onApply: (hex: string) => void; reveal: PaletteReveal | null
}) {
  const editor = useEditor()
  const [editing, setEditing] = useState(false)
  const card = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (reveal) card.current?.scrollIntoView({ block: 'nearest' })
  }, [reveal])
  const update = (next: Partial<BrandPalette>) => change((kit) => ({
    ...kit, palettes: kit.palettes.map((entry) => entry.id === palette.id ? { ...entry, ...next } : entry),
  }))
  const setColor = (index: number, color: BrandColor | null) => update({
    colors: color ? palette.colors.map((entry, i) => i === index ? color : entry) : palette.colors.filter((_, i) => i !== index),
  })
  const addColor = () => update({ colors: [...palette.colors, { hex: palette.colors.at(-1)?.hex ?? '#0D99FF', name: '' }] })
  return <div ref={card} className="slate-palette" data-primary={primary || undefined} data-editing={editing || undefined}
    data-highlight={!!reveal || undefined}>
    <div className="slate-palette-head">
      {palette.source?.startsWith('/assets/') && /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(palette.source) && <img className="slate-palette-source" src={palette.source} alt="" draggable={false}
        data-tooltip="Aus diesem Bild extrahiert" />}
      {editing ? <InlineText label="Palettenname" value={palette.name} onCommit={(name) => name && update({ name })} />
        : <strong data-tooltip={palette.name}>{palette.name}</strong>}
      {primary && !editing && <span className="slate-palette-badge" data-tooltip="Die erste Palette ist die Hauptpalette der Marke">Haupt</span>}
      <IconButton icon="frame" size={14} label="Als Farbtafel auf den Canvas legen" onClick={() => placePalette(editor, palette)} />
      <IconButton icon={editing ? 'check' : 'draw'} size={14} label={editing ? 'Fertig' : 'Palette bearbeiten'} active={editing}
        onClick={() => setEditing(!editing)} />
    </div>
    {!editing && (palette.colors.length ? <div className="slate-palette-strip">
      {palette.colors.map((color, i) => <StripColor key={`${i}:${color.hex}`} color={color} onApply={() => onApply(color.hex)} />)}
    </div> : <button type="button" className="slate-brand-add-color slate-palette-empty" onClick={() => { setEditing(true); addColor() }}>
      <Icon name="plus" size={12} /><span>Erste Farbe</span>
    </button>)}
    {editing && <>
      <div className="slate-brand-color-list">
        {palette.colors.map((color, i) => <ColorRow key={`${i}:${color.hex}`} color={color}
          onEdit={(next) => setColor(i, next)} onRemove={() => setColor(i, null)} />)}
        {palette.colors.length < 32 && <button type="button" className="slate-brand-add-color" aria-label="Farbe hinzufügen" onClick={addColor}>
          <Icon name="plus" size={12} /><span>Farbe</span>
        </button>}
      </div>
      <div className="slate-palette-foot">
        {!primary && <button type="button" className="slate-library-text-button" onClick={() => change((kit) => ({
          ...kit, palettes: [palette, ...kit.palettes.filter((entry) => entry.id !== palette.id)],
        }))}>Als Hauptpalette</button>}
        <button type="button" className="slate-brand-danger" onClick={() => change((kit) => ({
          ...kit, palettes: kit.palettes.filter((entry) => entry.id !== palette.id),
          presets: kit.presets.map((preset) => preset.palette === palette.id ? { ...preset, palette: '' } : preset),
        }))}>Palette löschen</button>
      </div>
    </>}
  </div>
}

function PresetCard({ preset, kit, change }: { preset: BrandPreset; kit: BrandKit; change: (change: Change) => void }) {
  const editor = useEditor()
  const [editing, setEditing] = useState(false)
  const update = (next: Partial<BrandPreset>) => change((current) => ({
    ...current, presets: current.presets.map((entry) => entry.id === preset.id ? { ...entry, ...next } : entry),
  }))
  const palette = kit.palettes.find(({ id }) => id === preset.palette)
  function use() {
    const center = editor.getViewportPageBounds().center
    const { w, h } = NODE_DEFS.generate
    editor.markHistoryStoppingPoint('Generator mit Preset')
    const id = createNode(editor, 'generate', { x: center.x - w / 2, y: center.y - h / 2 }, {
      preset: preset.id, palette: preset.palette, ...(preset.aspect ? { aspect: preset.aspect } : {}), ...(preset.mode ? { mode: preset.mode } : {}),
      ...(preset.transparent ? { transparent: true } : {}),
    })
    editor.select(id)
  }
  return <div className="slate-brand-card">
    <div className="slate-brand-card-title">
      {editing ? <InlineText label="Preset-Name" value={preset.name} onCommit={(name) => name && update({ name })} />
        : <strong>{preset.name}</strong>}
      <IconButton icon="sparkles" size={14} label="Generator mit diesem Preset anlegen" onClick={use} />
      <IconButton icon={editing ? 'check' : 'ellipsis'} size={14} label={editing ? 'Fertig' : 'Preset bearbeiten'} active={editing}
        onClick={() => setEditing(!editing)} />
    </div>
    {editing ? <div className="slate-brand-form">
      <InlineText label="Stilbeschreibung" multiline value={preset.prompt} placeholder="Stil, Material, Licht, Bildsprache …"
        onCommit={(prompt) => update({ prompt })} />
      <label><span>Palette</span><SelectControl label="Palette" value={preset.palette} onChange={(palette) => update({ palette })}>
        <option value="">Keine</option>{kit.palettes.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </SelectControl></label>
      <label><span>Format</span><SelectControl label="Format" value={preset.aspect ?? ''} onChange={(raw) => {
        const aspect = ASPECTS.find((value) => value === raw)
        update({ aspect: aspect as Aspect | undefined })
      }}>
        <option value="">Beliebig</option><option value="square">Quadrat</option><option value="landscape">Quer</option><option value="portrait">Hoch</option>
      </SelectControl></label>
      <label><span>Ausgabe</span><SelectControl label="Ausgabe" value={preset.mode ?? ''} onChange={(raw) => {
        const mode = OUTPUT_MODES.find((value) => value === raw)
        update({ mode: mode as OutputMode | undefined })
      }}>
        <option value="">Beliebig</option><option value="image">Bild</option><option value="svg">SVG</option>
      </SelectControl></label>
      <label><span>Hintergrund</span><SelectControl label="Hintergrund" value={preset.transparent ? 'transparent' : ''} onChange={(raw) => {
        // `transparent` only exists when on, like the other optional preset defaults.
        const on = raw === 'transparent'
        change((current) => ({
          ...current, presets: current.presets.map((entry) => {
            if (entry.id !== preset.id) return entry
            const { transparent: _off, ...rest } = entry
            return on ? { ...rest, transparent: true } : rest
          }),
        }))
      }}>
        <option value="">Normal</option><option value="transparent">Transparent (nur das Motiv)</option>
      </SelectControl></label>
      <button type="button" className="slate-brand-danger" onClick={() => change((current) => ({
        ...current, presets: current.presets.filter((entry) => entry.id !== preset.id),
      }))}>Preset löschen</button>
    </div> : <>
      {preset.prompt && <p className="slate-brand-note">{preset.prompt}</p>}
      {palette && <div className="slate-brand-mini">{palette.colors.slice(0, 8).map((color) => <i key={color.hex} style={{ background: color.hex }} />)}
        <span>{palette.name}</span></div>}
    </>}
  </div>
}

function TypeRoles({ kit, change }: { kit: BrandKit; change: (change: Change) => void }) {
  const [editing, setEditing] = useState<string>()
  return <>{kit.type.map((role) => {
    const update = (next: Partial<typeof role>) => change((current) => ({
      ...current, type: current.type.map((entry) => entry.id === role.id ? { ...entry, ...next } : entry),
    }))
    const open = editing === role.id
    return <div key={role.id} className="slate-brand-type">
      <button type="button" className="slate-brand-type-preview" aria-expanded={open} onClick={() => setEditing(open ? undefined : role.id)}
        data-tooltip="Schriftrolle bearbeiten">
        <span style={{ fontFamily: `var(--slate-${role.family})`, fontWeight: role.weight, letterSpacing: `${role.tracking}em`,
          fontSize: Math.min(26, Math.max(11, role.size * 0.45)) }}>Aa</span>
        <span className="slate-brand-type-name">{role.name}</span>
        <span className="slate-brand-type-spec">{FONT_FAMILIES[role.family]} · {role.weight} · {role.size}/{Math.round(role.size * role.lineHeight)}</span>
      </button>
      {open && <div className="slate-brand-form slate-brand-type-form">
        <label><span>Schrift</span><SelectControl label="Schrift" value={role.family} onChange={(family) => update({ family: family as FontFamily })}>
          {Object.entries(FONT_FAMILIES).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </SelectControl></label>
        {([['weight', 'Stärke', 100, 900, 100], ['size', 'Größe', 6, 400, 1], ['lineHeight', 'Zeilenhöhe', 0.8, 3, 0.05], ['tracking', 'Laufweite (em)', -0.2, 0.5, 0.005]] as const)
          .map(([key, label, min, max, step]) => <label key={key}><span>{label}</span>
            <input type="number" min={min} max={max} step={step} value={role[key]}
              onChange={(event) => {
                const value = Number(event.currentTarget.value)
                if (Number.isFinite(value)) update({ [key]: Math.min(max, Math.max(min, value)) })
              }} /></label>)}
      </div>}
    </div>
  })}</>
}

function Assets({ kit, change }: { kit: BrandKit; change: (change: Change) => void }) {
  const editor = useEditor()
  const [editing, setEditing] = useState<string>()
  if (!kit.assets.length) return <p className="slate-brand-empty">Bild auswählen → „Ins Marken-Kit“ oder „Als Logo“.</p>
  const editingAsset = kit.assets.find((a) => a.id === editing)
  return <>
    <div className="slate-brand-assets">
      {kit.assets.map((asset) => {
        const div = kit.divisions?.find((d) => d.id === asset.division)
        const tip = [
          `${asset.name} · ${asset.role === 'logo' ? 'Logo' : 'Referenz'}`,
          div ? `Sparte: ${div.name}` : '',
          asset.note ? asset.note : '',
          'Klick: auf den Canvas legen',
        ].filter(Boolean).join('\n')
        return <div key={asset.id} className="slate-brand-asset" data-annotated={asset.note ? true : undefined}>
          <button type="button" data-tooltip={tip}
            onClick={() => {
              const center = editor.getViewportPageBounds().center
              const w = Math.min(asset.w, 480)
              editor.markHistoryStoppingPoint('Marken-Asset platzieren')
              const id = placeImage(editor, asset, { x: center.x - w / 2, y: center.y - (asset.h * w / asset.w) / 2 }, w, { name: asset.name })
              editor.select(id)
            }}><img src={thumbSrc(asset.src, 128)} alt={asset.name} draggable={false} /></button>
          {asset.role === 'logo' && <span className="slate-brand-badge">Logo</span>}
          {div && <i className="slate-brand-asset-div" style={{ background: div.accent }} title={div.name} />}
          <IconButton icon="draw" size={10} label={`${asset.name} kommentieren`} className="slate-brand-asset-edit"
            onClick={() => setEditing(editing === asset.id ? undefined : asset.id)} />
          <IconButton icon="close" size={10} label={`${asset.name} entfernen`} className="slate-brand-asset-remove"
            onClick={() => change((current) => ({ ...current, assets: current.assets.filter(({ id }) => id !== asset.id) }))} />
        </div>
      })}
    </div>
    {editingAsset && <AssetMetaEditor asset={editingAsset} kit={kit} onClose={() => setEditing(undefined)}
      onUpdate={(patch) => change((current) => ({
        ...current,
        assets: current.assets.map((entry) => entry.id === editingAsset.id ? { ...entry, ...patch } : entry),
      }))} />}
  </>
}

function Tastes({ kit, change }: { kit: BrandKit; change: (change: Change) => void }) {
  const editor = useEditor()
  const ui = useBoardUi()
  const frames = useValue('Taste-Rahmen', () => new Map(kit.tastes.map(entry =>
    [entry.id, entry.board === ui.board ? tasteFrame(editor, entry.slug) : undefined])), [editor, kit, ui.board])
  if (!kit.tastes.length) return <p className="slate-brand-empty">Noch keine Taste übernommen.</p>
  return <>{kit.tastes.map(entry => <article className="slate-brand-card slate-taste" key={entry.id}>
    <strong>{entry.name}</strong>
    {entry.feels && <p>{entry.feels}</p>}
    {entry.rules.length > 0 && <ul>{entry.rules.map((rule, i) => <li key={i}>{rule}</li>)}</ul>}
    {entry.avoid && <p><b>Vermeiden</b> {entry.avoid}</p>}
    <div className="slate-palette-foot">
      <button type="button" className="slate-library-text-button" disabled={entry.board === ui.board ? !frames.get(entry.id) : !ui.boards.includes(entry.board)}
        onClick={async () => {
          const frame = frames.get(entry.id)
          if (frame) editor.select(frame.id).zoomToSelection({ animation: { duration: 200 } })
          else if (await ui.flush()) location.assign('/?' + new URLSearchParams({ board: entry.board, taste: entry.slug }))
        }}>Zeigen</button>
      <button type="button" className="slate-brand-danger" onClick={() => change(current => ({
        ...current, tastes: current.tastes.filter(e => e.id !== entry.id),
      }))}>Entfernen</button>
    </div>
  </article>)}</>
}

export function BrandPanel() {
  const editor = useEditor()
  const { addToast } = useToasts()
  const { name, kit, error } = useBrandKit(editor)
  const selection = useValue('slate brand selection count', () => editor.getSelectedShapeIds().length, [editor])
  const [saveError, setSaveError] = useState('')
  const request = useValue('slate palette reveal', () => paletteRequest(editor).get(), [editor])
  const reveal = request?.kit === name ? request : null
  useEffect(() => {
    if (!reveal) return
    const timer = setTimeout(() => {
      const current = paletteRequest(editor)
      if (current.get() === reveal) current.set(null)
    }, 2000)
    return () => clearTimeout(timer)
  }, [editor, reveal])
  if (!kit) return <p className="slate-brand-empty">{error ?? 'Marken-Kit wird geladen …'}</p>

  const change = (fn: Change) => {
    setSaveError('')
    updateBrandKit(name, fn).catch((reason: unknown) => setSaveError(reason instanceof Error ? reason.message : String(reason)))
  }

  function apply(hex: string) {
    const selected = editor.getSelectedShapes()
    const direct = applyColor(editor, hex, selected)
    const hasSvg = selected.some((shape) => !editor.isShapeOrAncestorLocked(shape) && svgImageAsset(editor, shape))
    if (hasSvg) {
      void recolorSvgShapes(editor, hex, selected).then((changed) => {
        if (!direct && !changed) {
          void navigator.clipboard?.writeText(hex).then(() => addToast({ title: `${hex} kopiert`, severity: 'info' }), () => {})
        }
      })
      return
    }
    if (direct) return
    void navigator.clipboard?.writeText(hex).then(() => addToast({ title: `${hex} kopiert`, severity: 'info' }), () => {})
  }

  return <div className="slate-brand">
    <div className="slate-brand-head">
      <InlineText label="Markenname" value={kit.name} onCommit={(value) => value && change((current) => ({ ...current, name: value }))} />
      <IconButton icon="export" size={14} label="Export-Paket für die Website schreiben (tokens.css, BRAND.md, Assets)" onClick={() => {
        void fetch(`/api/brands/${encodeURIComponent(name)}/export`, { method: 'POST' })
          .then(async (res) => {
            const body = await res.json()
            if (!res.ok) throw new Error(body.error ?? `Export fehlgeschlagen (${res.status})`)
            addToast({
              title: body.syncedDir ? 'Marken-Paket exportiert & synchronisiert' : 'Marken-Paket exportiert',
              description: body.syncedDir
                ? `${body.files.length} Dateien → exports/${name}-kit/ & ${body.syncedDir}`
                : `${body.files.length} Dateien nach exports/${name}-kit/ (tokens.css, BRAND.md, Assets, Effekte).`,
              severity: 'success',
            })
          })
          .catch((err: unknown) => addToast({ title: 'Export fehlgeschlagen', description: err instanceof Error ? err.message : String(err), severity: 'error' }))
      }} />
      <IconButton icon="copy" size={14} label="Design-Tokens (CSS) kopieren" onClick={() => {
        void navigator.clipboard?.writeText(brandTokensCss(kit)).then(
          () => addToast({ title: 'Design-Tokens kopiert', description: `Auch abrufbar unter /api/brands/${name}/tokens.css`, severity: 'success' }),
          () => addToast({ title: 'Kopieren fehlgeschlagen', severity: 'error' }))
      }} />
    </div>
    <InlineText label="Markenkontext" multiline value={kit.description} placeholder="Worum geht es? Zielgruppe, Haltung, Tonalität … (fließt in Generierungen ein)"
      onCommit={(description) => change((current) => ({ ...current, description }))} />
    {saveError && <p className="slate-brand-error" role="alert">{saveError}</p>}

    <Group id="divisions" title="Sparten" count={kit.divisions?.length ?? 0} action={<IconButton icon="plus" size={14} label="Sparte hinzufügen" onClick={() => change((current) => {
      const existing = current.divisions ?? []
      const divName = uniqueName('Neue Sparte', existing.map((d) => d.name))
      return {
        ...current,
        divisions: [...existing, {
          id: brandId(divName, existing.map((d) => d.id)), name: divName, subtitle: '', accent: '#FF4D00',
          palette: current.palettes[0]?.id ?? '', mood: '', whenToUse: '',
        }],
      }
    })} />}>
      <DivisionsSection kit={kit} change={change} />
    </Group>

    <Group id="identity" title="Markenkern & Angebote" count={kit.identity?.offers.length}>
      <IdentitySection kit={kit} change={change} />
    </Group>

    <Group id="motifs" title="Motiv-Welt & Regeln" count={kit.motifs?.family.length}>
      <MotifsSection kit={kit} change={change} />
    </Group>

    <Group id="colors" title="Farben" reveal={reveal} count={kit.palettes.length} action={<IconButton icon="plus" size={14} label="Palette hinzufügen" onClick={() => change((current) => {
      const paletteName = uniqueName(current.palettes.length ? 'Neue Palette' : 'Markenfarben', current.palettes.map(({ name }) => name))
      return { ...current, palettes: [...current.palettes, { id: brandId(paletteName, current.palettes.map(({ id }) => id)), name: paletteName, colors: [] }] }
    })} />}>
      {kit.palettes.length ? <div className="slate-palettes" data-selection={selection > 0 || undefined}>
        {kit.palettes.map((palette, index) => <PaletteCard key={palette.id} palette={palette} primary={index === 0} change={change} onApply={apply}
          reveal={reveal?.id === palette.id ? reveal : null} />)}
      </div> : <p className="slate-brand-empty">Noch keine Farben. „+“ für eine Palette – oder ein Bild auswählen → „Farben“.</p>}
    </Group>

    <Group id="blocks" title="Bausteine & Sync" count={(kit.blocks?.length ?? 0) + (kit.effectPresets?.length ?? 0)}>
      <BlocksAndSyncSection kit={kit} change={change} />
    </Group>

    {kit.tastes.length > 0 && <Group id="taste" title="UI-Studien" count={kit.tastes.length}>
      <Tastes kit={kit} change={change} />
    </Group>}

    <Group id="type" title="Typografie" count={kit.type.length}>
      <TypeRoles kit={kit} change={change} />
    </Group>

    <Group id="assets" title="Logos & Referenzen" count={kit.assets.length}>
      <Assets kit={kit} change={change} />
    </Group>

    <Group id="presets" title="Presets" count={kit.presets.length} action={<IconButton icon="plus" size={14} label="Preset hinzufügen" onClick={() => change((current) => {
      const presetName = `Preset ${current.presets.length + 1}`
      return { ...current, presets: [...current.presets, { id: brandId(presetName, current.presets.map(({ id }) => id)), name: presetName, prompt: '', refs: [], palette: current.palettes[0]?.id ?? '' }] }
    })} />}>
      {kit.presets.length ? kit.presets.map((preset) => <PresetCard key={preset.id} preset={preset} kit={kit} change={change} />)
        : <p className="slate-brand-empty">Stil, Palette und Format für die Generator-Karte – einmal festlegen, dann per Klick verwenden.</p>}
    </Group>
  </div>
}
