import { useRef, useState } from 'react'
import { createShapeId, useEditor, useToasts } from 'tldraw'
import {
  brandId, type BrandAsset, type BrandBlock, type BrandDivision, type BrandIdentity, type BrandKit, type BrandMotif, type BrandMotifs, type BrandOffer,
} from '../../shared/brand'
import { buildProductionChain, defaultEffectForDivision } from '../adapt/chain'
import { createNode, NODE_DEFS } from '../pipeline/model'
import { ColorPicker } from '../ui/ColorPicker'
import { SelectControl } from '../ui/Fields'
import { Icon, IconButton } from '../ui/Icon'

type Change = (kit: BrandKit) => BrandKit

/** Text input that commits on blur / Enter so typing does not save on every keystroke. */
function BrainText({ value, label, onCommit, multiline, rows = 2, placeholder }: {
  value: string; label: string; onCommit: (value: string) => void; multiline?: boolean; rows?: number; placeholder?: string
}) {
  const [draft, setDraft] = useState<string>()
  const props = {
    'aria-label': label, value: draft ?? value, placeholder, spellCheck: false,
    onChange: (event: { currentTarget: { value: string } }) => setDraft(event.currentTarget.value),
    onBlur: () => { if (draft !== undefined && draft !== value) onCommit(draft.trim()); setDraft(undefined) },
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      event.stopPropagation()
      if (event.key === 'Escape') { setDraft(undefined); (event.currentTarget as HTMLElement).blur() }
      if (event.key === 'Enter' && (!multiline || event.metaKey || event.ctrlKey)) (event.currentTarget as HTMLElement).blur()
    },
  }
  return multiline ? <textarea className="slate-brand-text" rows={rows} {...props} /> : <input className="slate-brand-text" {...props} />
}

const emptyIdentity = (): BrandIdentity => ({ positioning: '', audience: '', voice: '', offers: [], ideas: [] })
const emptyMotifs = (): BrandMotifs => ({ principle: '', family: [], signatures: [], avoid: '' })

/** Markenkern, Zielgruppe, Tonalität & Angebote (Brand Brain). */
export function IdentitySection({ kit, change }: { kit: BrandKit; change: (fn: Change) => void }) {
  const identity = kit.identity ?? emptyIdentity()
  const [editingOffer, setEditingOffer] = useState<string>()
  const setIdentity = (patch: Partial<BrandIdentity>) => change((current) => ({
    ...current, identity: { ...(current.identity ?? emptyIdentity()), ...patch },
  }))
  const updateOffer = (id: string, patch: Partial<BrandOffer>) => setIdentity({
    offers: identity.offers.map((entry) => entry.id === id ? { ...entry, ...patch } : entry),
  })
  const addOffer = () => {
    const id = brandId('angebot', identity.offers.map((o) => o.id))
    setIdentity({ offers: [...identity.offers, { id, name: 'Neues Angebot', summary: '', deliverables: [] }] })
    setEditingOffer(id)
  }

  return <div className="slate-brain-stack">
    <label className="slate-brain-field">
      <span>Positionierung</span>
      <BrainText multiline rows={3} label="Positionierung" value={identity.positioning}
        placeholder="Wofür steht die Marke? Kernversprechen & Differenzierung …"
        onCommit={(positioning) => setIdentity({ positioning })} />
    </label>
    <label className="slate-brain-field">
      <span>Zielgruppe</span>
      <BrainText label="Zielgruppe" value={identity.audience} placeholder="z. B. Führungskräfte, Gründer, High Ticket"
        onCommit={(audience) => setIdentity({ audience })} />
    </label>
    <label className="slate-brain-field">
      <span>Tonalität</span>
      <BrainText multiline rows={2} label="Tonalität" value={identity.voice}
        placeholder="z. B. Souverän, ruhig, europäisch, präzise – ohne Hype"
        onCommit={(voice) => setIdentity({ voice })} />
    </label>
    <div className="slate-brain-subhead">
      <span>Angebote</span>
      <IconButton icon="plus" size={12} label="Angebot hinzufügen" onClick={addOffer} />
    </div>
    {identity.offers.map((offer) => {
      const open = editingOffer === offer.id
      const div = kit.divisions?.find((d) => d.id === offer.division)
      return <div key={offer.id} className="slate-brand-card slate-brain-item">
        <div className="slate-brand-card-title">
          {div && <i className="slate-division-dot" style={{ background: div.accent }} data-tooltip={`Sparte: ${div.name}`} />}
          {open ? <BrainText label="Angebotsname" value={offer.name} onCommit={(name) => name && updateOffer(offer.id, { name })} />
            : <strong>{offer.name}</strong>}
          <IconButton icon={open ? 'check' : 'draw'} size={12} label={open ? 'Fertig' : 'Bearbeiten'} active={open}
            onClick={() => setEditingOffer(open ? undefined : offer.id)} />
        </div>
        {open ? <div className="slate-brand-form">
          <BrainText multiline rows={2} label="Beschreibung" value={offer.summary} placeholder="Kurzbeschreibung …"
            onCommit={(summary) => updateOffer(offer.id, { summary })} />
          {(kit.divisions?.length ?? 0) > 0 && <label><span>Sparte</span>
            <SelectControl label="Sparte" value={offer.division ?? ''} onChange={(division) => updateOffer(offer.id, { division: division || undefined })}>
              <option value="">Alle / Dachmarke</option>
              {(kit.divisions ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </SelectControl>
          </label>}
          <BrainText label="Bestandteile (kommagetrennt)" value={offer.deliverables.join(', ')} placeholder="Setup, Updates, Zertifikat …"
            onCommit={(raw) => updateOffer(offer.id, { deliverables: raw.split(',').map((s) => s.trim()).filter(Boolean) })} />
          <button type="button" className="slate-brand-danger"
            onClick={() => setIdentity({ offers: identity.offers.filter((entry) => entry.id !== offer.id) })}>Angebot löschen</button>
        </div> : offer.summary ? <p className="slate-brand-note">{offer.summary}</p> : null}
      </div>
    })}
  </div>
}

/** Sub-brands / divisions (e.g. a consulting vs. a premium line). */
export function DivisionsSection({ kit, change }: { kit: BrandKit; change: (fn: Change) => void }) {
  const editor = useEditor()
  const divisions = kit.divisions ?? []
  const [editing, setEditing] = useState<string>()
  const [picking, setPicking] = useState<string>()
  const swatchRef = useRef<HTMLButtonElement>(null)

  const update = (id: string, patch: Partial<BrandDivision>) => change((current) => ({
    ...current, divisions: (current.divisions ?? []).map((entry) => entry.id === id ? { ...entry, ...patch } : entry),
  }))

  const spawnGenerator = (division: BrandDivision) => {
    const center = editor.getViewportPageBounds().center
    const { w, h } = NODE_DEFS.generate
    editor.markHistoryStoppingPoint(`Generator für ${division.name}`)
    const id = createNode(editor, 'generate', { x: center.x - w / 2, y: center.y - h / 2 }, {
      division: division.id,
      ...(division.palette ? { palette: division.palette } : {}),
      ...(division.preset ? { preset: division.preset } : {}),
    })
    editor.select(id)
  }

  const spawnChain = (division: BrandDivision) => {
    buildProductionChain(editor, {
      division: division.id,
      palette: division.palette || undefined,
      preset: division.preset || undefined,
      compare: true,
      effectPreset: defaultEffectForDivision(division.id),
    })
  }

  if (!divisions.length) {
    return <p className="slate-brand-empty">Noch keine Sparten. „+“ für Sparten wie Beratung oder Premium.</p>
  }

  return <>{divisions.map((div) => {
    const open = editing === div.id
    return <div key={div.id} className="slate-brand-card slate-division-card">
      <div className="slate-brand-card-title">
        <button ref={picking === div.id ? swatchRef : undefined} type="button" className="slate-division-swatch"
          style={{ background: div.accent }} aria-label={`Akzentfarbe ${div.name}`} data-tooltip={`Akzent: ${div.accent}`}
          onClick={() => { if (open) setPicking(picking === div.id ? undefined : div.id) }} />
        {open ? <BrainText label="Spartenname" value={div.name} onCommit={(name) => name && update(div.id, { name })} />
          : <strong data-tooltip={div.subtitle || div.name}>{div.name}</strong>}
        <IconButton icon="wire" size={13} label={`Studio-Kette für „${div.name}“ (Generator Beide → Effekt-Studio)`} onClick={() => spawnChain(div)} />
        <IconButton icon="sparkles" size={13} label={`Generator für „${div.name}“ anlegen`} onClick={() => spawnGenerator(div)} />
        <IconButton icon={open ? 'check' : 'draw'} size={13} label={open ? 'Fertig' : 'Sparte bearbeiten'} active={open}
          onClick={() => { setEditing(open ? undefined : div.id); setPicking(undefined) }} />
      </div>
      {picking === div.id && swatchRef.current && <ColorPicker label={`Akzent ${div.name}`} value={div.accent} anchor={swatchRef.current}
        onChange={(accent) => update(div.id, { accent })} onClose={() => setPicking(undefined)} />}
      {open ? <div className="slate-brand-form">
        <BrainText label="Untertitel" value={div.subtitle} placeholder="z. B. Umsetzung & persönliches Setup"
          onCommit={(subtitle) => update(div.id, { subtitle })} />
        <BrainText multiline rows={2} label="Stimmung & Bildwelt" value={div.mood} placeholder="Energie, Materialien, Kontrast …"
          onCommit={(mood) => update(div.id, { mood })} />
        <BrainText label="Einsatz" value={div.whenToUse} placeholder="Wann diese Sparte greift …"
          onCommit={(whenToUse) => update(div.id, { whenToUse })} />
        <label><span>Palette</span>
          <SelectControl label="Palette" value={div.palette} onChange={(palette) => update(div.id, { palette })}>
            <option value="">Nur Akzentfarbe</option>
            {kit.palettes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </SelectControl>
        </label>
        <label><span>Preset</span>
          <SelectControl label="Preset" value={div.preset ?? ''} onChange={(preset) => update(div.id, { preset: preset || undefined })}>
            <option value="">Keins</option>
            {kit.presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </SelectControl>
        </label>
        <button type="button" className="slate-brand-danger"
          onClick={() => change((current) => ({ ...current, divisions: (current.divisions ?? []).filter((d) => d.id !== div.id) }))}>
          Sparte löschen
        </button>
      </div> : <>
        {div.subtitle && <span className="slate-division-sub">{div.subtitle} · <code>{div.accent}</code></span>}
        {div.mood && <p className="slate-brand-note">{div.mood}</p>}
      </>}
    </div>
  })}</>
}

/** Motif family, signature techniques & strict avoid rules. */
export function MotifsSection({ kit, change }: { kit: BrandKit; change: (fn: Change) => void }) {
  const motifs = kit.motifs ?? emptyMotifs()
  const [editingMotif, setEditingMotif] = useState<string>()
  const setMotifs = (patch: Partial<BrandMotifs>) => change((current) => ({
    ...current, motifs: { ...(current.motifs ?? emptyMotifs()), ...patch },
  }))
  const updateMotif = (id: string, patch: Partial<BrandMotif>) => setMotifs({
    family: motifs.family.map((entry) => entry.id === id ? { ...entry, ...patch } : entry),
  })
  const addMotif = () => {
    const id = brandId('motiv', motifs.family.map((m) => m.id))
    setMotifs({ family: [...motifs.family, { id, name: 'Neues Motiv', meaning: '', useFor: '' }] })
    setEditingMotif(id)
  }

  return <div className="slate-brain-stack">
    <label className="slate-brain-field">
      <span>Leitprinzip</span>
      <BrainText multiline rows={2} label="Visuelles Leitprinzip" value={motifs.principle}
        placeholder="z. B. Europäische Baukunst × Digitale Präzision"
        onCommit={(principle) => setMotifs({ principle })} />
    </label>
    <div className="slate-brain-subhead">
      <span>Motiv-Familie</span>
      <IconButton icon="plus" size={12} label="Motiv hinzufügen" onClick={addMotif} />
    </div>
    <div className="slate-motif-chips">
      {motifs.family.map((motif) => {
        const open = editingMotif === motif.id
        return open ? <div key={motif.id} className="slate-brand-card slate-brain-item slate-motif-editor">
          <div className="slate-brand-card-title">
            <BrainText label="Motivname" value={motif.name} onCommit={(name) => name && updateMotif(motif.id, { name })} />
            <IconButton icon="check" size={12} label="Fertig" active onClick={() => setEditingMotif(undefined)} />
          </div>
          <BrainText label="Bedeutung" value={motif.meaning} placeholder="Wofür steht es?"
            onCommit={(meaning) => updateMotif(motif.id, { meaning })} />
          <BrainText label="Einsatz" value={motif.useFor} placeholder="z. B. Website-Footer, Hero, Siegel"
            onCommit={(useFor) => updateMotif(motif.id, { useFor })} />
          <button type="button" className="slate-brand-danger"
            onClick={() => setMotifs({ family: motifs.family.filter((m) => m.id !== motif.id) })}>Motiv entfernen</button>
        </div> : <button key={motif.id} type="button" className="slate-motif-chip"
          data-tooltip={`${motif.name}${motif.meaning ? ` — ${motif.meaning}` : ''}${motif.useFor ? `\nEinsatz: ${motif.useFor}` : ''}\nKlick zum Bearbeiten`}
          onClick={() => setEditingMotif(motif.id)}>{motif.name}</button>
      })}
    </div>
    <label className="slate-brain-field">
      <span>Signature-Techniken</span>
      <BrainText label="Signature-Techniken (kommagetrennt)" value={motifs.signatures.join(', ')}
        placeholder="Offset-Dither, Edge-ASCII, Motion Blur, Wachssiegel …"
        onCommit={(raw) => setMotifs({ signatures: raw.split(',').map((s) => s.trim()).filter(Boolean) })} />
    </label>
    <label className="slate-brain-field">
      <span>Vermeiden (Anti-Liste)</span>
      <BrainText multiline rows={2} label="Vermeiden" value={motifs.avoid}
        placeholder="z. B. Keine Wappentiere, kein AI-Neon, keine Fake-SVGs …"
        onCommit={(avoid) => setMotifs({ avoid })} />
    </label>
  </div>
}

/** Inline metadata editor for a saved BrandAsset (note, division, tags). */
export function AssetMetaEditor({ asset, kit, onUpdate, onClose }: {
  asset: BrandAsset; kit: BrandKit; onUpdate: (patch: Partial<BrandAsset>) => void; onClose: () => void
}) {
  return <div className="slate-brand-card slate-asset-editor">
    <div className="slate-brand-card-title">
      <BrainText label="Name" value={asset.name} onCommit={(name) => name && onUpdate({ name })} />
      <IconButton icon="check" size={12} label="Fertig" active onClick={onClose} />
    </div>
    <div className="slate-brand-form">
      <BrainText multiline rows={2} label="Was ist daran gut?" value={asset.note ?? ''}
        placeholder="Was übernehmen wir hieraus? (z. B. Offset-Dither, Footer-Aufbau …)"
        onCommit={(note) => onUpdate({ note: note || undefined })} />
      {(kit.divisions?.length ?? 0) > 0 && <label><span>Sparte</span>
        <SelectControl label="Sparte" value={asset.division ?? ''} onChange={(division) => onUpdate({ division: division || undefined })}>
          <option value="">Allgemein</option>
          {(kit.divisions ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </SelectControl>
      </label>}
      <BrainText label="Tags (kommagetrennt)" value={(asset.tags ?? []).join(', ')} placeholder="dither, footer, hero …"
        onCommit={(raw) => {
          const tags = raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
          onUpdate({ tags: tags.length ? tags : undefined })
        }} />
    </div>
  </div>
}

/** Curated reusable HTML blocks, saved Effect Studio presets & website repo sync target. */
export function BlocksAndSyncSection({ kit, change }: { kit: BrandKit; change: (fn: Change) => void }) {
  const editor = useEditor()
  const { addToast } = useToasts()
  const blocks = kit.blocks ?? []
  const fxPresets = kit.effectPresets ?? []

  function placeBlock(block: BrandBlock) {
    const center = editor.getViewportPageBounds().center
    const id = createShapeId()
    editor.markHistoryStoppingPoint(`Baustein „${block.name}“ einfügen`)
    editor.createShape({
      id,
      type: 'html',
      x: Math.round(center.x - block.w / 2),
      y: Math.round(center.y - block.h / 2),
      props: { w: block.w, h: block.h, src: block.src, title: block.name },
      ...(block.division ? { meta: { division: block.division } } : {}),
    })
    editor.select(id)
    addToast({ title: `Baustein „${block.name}“ eingefügt`, severity: 'success' })
  }

  return <div className="slate-brain-stack">
    {blocks.length > 0 && <>
      <div className="slate-brain-subhead"><span>HTML-Bausteine ({blocks.length})</span></div>
      {blocks.map((block) => <div key={block.id} className="slate-brand-card slate-brain-item">
        <div className="slate-brand-card-title">
          <strong data-tooltip={block.src}>{block.name}</strong>
          <IconButton icon="plus" size={12} label="Baustein auf Canvas einfügen" onClick={() => placeBlock(block)} />
          <IconButton icon="close" size={12} label="Baustein entfernen" onClick={() => change((current) => ({
            ...current, blocks: (current.blocks ?? []).filter((b) => b.id !== block.id),
          }))} />
        </div>
        <span className="slate-division-sub">{block.w} × {block.h}{block.division ? ` · ${block.division}` : ''}{block.note ? ` · ${block.note}` : ''}</span>
      </div>)}
    </>}

    {fxPresets.length > 0 && <>
      <div className="slate-brain-subhead"><span>Effekt-Presets ({fxPresets.length})</span></div>
      {fxPresets.map((preset) => <div key={preset.id} className="slate-brand-card slate-brain-item">
        <div className="slate-brand-card-title">
          <strong>{preset.name}</strong>
          <IconButton icon="close" size={12} label="Effekt-Preset entfernen" onClick={() => change((current) => ({
            ...current, effectPresets: (current.effectPresets ?? []).filter((p) => p.id !== preset.id),
          }))} />
        </div>
        <span className="slate-division-sub">{preset.params.mode} · {preset.params.composite}{preset.params.grade !== 'none' ? ` · ${preset.params.grade}` : ''}</span>
      </div>)}
    </>}

    {!blocks.length && !fxPresets.length && <p className="slate-brand-empty">
      HTML-Entwurf auswählen → „Als Baustein“ oder im Effekt-Studio „+“ zum Speichern.
    </p>}

    <label className="slate-brain-field">
      <span>Projekt-Sync Zielordner (z. B. Website-Repo)</span>
      <BrainText label="Export-Zielordner" value={kit.exportTarget ?? ''}
        placeholder="~/Developer/meine-website/brand-kit"
        onCommit={(raw) => change((current) => ({ ...current, exportTarget: raw.trim() || undefined }))} />
    </label>
  </div>
}
