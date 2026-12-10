import { useEffect, useRef, useState } from 'react'
import type { Editor } from 'tldraw'
import { AGENT_MODELS, agentEfforts, agentModel, clampAgentEffort, effortLabel, isAgentEffort } from '../../shared/agents'
import {
  DEFAULT_GENERATE_AGENTS, DEFAULT_IMAGE_AGENTS, generateAgent, generateEngine, imageGeneratorFor,
  type BriefingMode, type ImageGenerator, type OutputMode,
} from '../../shared/pipeline'
import { ProviderIcon } from '../agent/ProviderIcon'
import { Icon } from '../ui/Icon'
import type { NodeProps, PipelineNode } from './model'
import { useStop } from './stop'

/** Models a card can use for an output (and image generator, when mode is `image`). */
export const generateModels = (mode: OutputMode, generator?: ImageGenerator) => AGENT_MODELS.filter((model) => {
  const engine = generateEngine(mode, model.id)
  if (!engine) return false
  if (mode === 'image' && generator) return generator === 'nano-banana-3' ? engine === 'antigravity' : engine === 'codex'
  return true
})

const IMAGE_GENERATORS: { id: ImageGenerator; label: string; provider: 'codex' | 'antigravity'; tooltip: string }[] = [
  { id: 'gpt-image', label: 'GPT', provider: 'codex', tooltip: 'GPT Image (Codex) – stark bei Transparenz, Text und präzisen Edits' },
  { id: 'nano-banana-3', label: 'Nano 3', provider: 'antigravity', tooltip: 'Nano Banana 3 (Antigravity) – stark bei Fotorealismus, Licht und Material' },
]

const BRIEFING_OPTIONS: { id: BriefingMode; label: string; hint: string }[] = [
  { id: 'enhance', label: 'Art Director', hint: 'Macht aus kurzen Ideen ein präzises Studio-Briefing (Licht, Optik, Material, echte Varianten).' },
  { id: 'direct', label: 'Direkt', hint: 'Übergibt deinen Prompt möglichst wörtlich ans Bildmodell – ideal für fertige Prompts.' },
]

/**
 * Compact engine bar of a generate card:
 * - Image mode: GPT Image / Nano Banana 3 switcher + Options popover (Briefing style, model, effort, memory, self-check)
 * - SVG mode: Model selector + Options popover (Effort, memory)
 */
export function EngineRow({ editor, node, disabled }: { editor: Editor; node: PipelineNode; disabled: boolean }) {
  const stop = useStop(editor)
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const { mode, agents, briefingMode, memory, selfCheck, compare, session } = node.props
  const agent = generateAgent(mode, agents[mode])
  const model = agentModel(agent.model)
  const generator = imageGeneratorFor(agent.model)
  const models = generateModels(mode, mode === 'image' ? generator : undefined)
  const efforts = agentEfforts(model?.provider)
  const update = (props: Partial<NodeProps>) => editor.updateShape({ id: node.id, type: 'pipeline-node', props })

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrap.current?.contains(event.target)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])

  const setAgent = (change: Partial<typeof agent>) => {
    const nextModel = change.model ?? agent.model
    const provider = agentModel(nextModel)?.provider
    const nextEffort = provider ? clampAgentEffort(provider, change.effort ?? agent.effort) : (change.effort ?? agent.effort)
    update({ agents: { ...agents, [mode]: { model: nextModel, effort: nextEffort } } })
  }

  const switchGenerator = (next: ImageGenerator | 'both') => {
    if (next === 'both') {
      update({ compare: true })
      return
    }
    const target = DEFAULT_IMAGE_AGENTS[next]
    const nextEffort = clampAgentEffort(agentModel(target.model)?.provider ?? 'codex', agent.effort)
    update({
      compare: false,
      ...(next !== generator ? { agents: { ...agents, [mode]: { model: target.model, effort: nextEffort } } } : {}),
    })
  }

  const continues = memory && !compare && session?.mode === mode && session.model === agent.model
  const defaultAgent = mode === 'image' ? DEFAULT_IMAGE_AGENTS[generator] : DEFAULT_GENERATE_AGENTS.svg
  const customEngine = agent.model !== defaultAgent.model || agent.effort !== defaultAgent.effort
  const hasBadge = continues || (mode === 'image' && briefingMode === 'direct') || !memory || !selfCheck || customEngine

  const optionsSummary = [
    compare && mode === 'image' ? 'Vergleich: GPT Image + Nano Banana 3 parallel' : `${model?.label ?? agent.model} · ${effortLabel(agent.effort)}`,
    mode === 'image' ? `Briefing: ${briefingMode === 'direct' ? 'Direkt' : 'Art Director'}` : '',
    memory ? (continues ? `Gedächtnis aktiv (${session.runs} ${session.runs === 1 ? 'Lauf' : 'Läufe'})` : 'Gedächtnis an') : 'Gedächtnis aus',
    selfCheck ? (mode === 'svg' ? 'Visuelle SVG-Prüfung an' : 'Qualitätskontrolle an') : 'Selbstkontrolle aus',
  ].filter(Boolean).join('\n')

  return <div {...stop} ref={wrap} className="pipeline-row pipeline-engine">
    {mode === 'image' ? (
      <div className="pipeline-segmented pipeline-generator" role="radiogroup" aria-label="Bildgenerator">
        {IMAGE_GENERATORS.map((entry) => <button key={entry.id} type="button" role="radio"
          aria-checked={!compare && generator === entry.id} disabled={disabled}
          aria-label={entry.label} data-tooltip={entry.tooltip}
          onClick={() => switchGenerator(entry.id)}>
          <ProviderIcon provider={entry.provider} size={12} />
          <span>{entry.label}</span>
        </button>)}
        <button type="button" role="radio" aria-checked={compare} disabled={disabled}
          aria-label="Beide vergleichen"
          data-tooltip="Beide parallel vergleichen: GPT Image & Nano Banana 3 laufen gleichzeitig auf demselben Brief"
          onClick={() => switchGenerator('both')}>
          <Icon name="sparkles" size={11} />
          <span>Beide</span>
        </button>
      </div>
    ) : (
      <label className="pipeline-select pipeline-model" data-tooltip={`SVG-Modell: ${model?.label ?? agent.model}`}>
        <Icon name="vector" size={14} />
        <select value={agent.model} disabled={disabled} aria-label="Modell" onChange={(event) => setAgent({ model: event.currentTarget.value })}>
          {models.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
        </select>
        <Icon name="chevron" size={12} className="pipeline-select-chevron" />
      </label>
    )}
    <button type="button" className="pipeline-toggle pipeline-options-trigger"
      aria-expanded={open} aria-pressed={open} disabled={disabled}
      aria-label="Optionen" data-continues={hasBadge || undefined}
      data-tooltip={`Optionen\n${optionsSummary}`}
      onClick={() => setOpen(!open)}>
      <Icon name="sliders" size={14} />
    </button>
    {open && <div className="pipeline-options-popover" role="dialog" aria-label="Generierungsoptionen">
      {mode === 'image' && <div className="pipeline-opt-group">
        <div className="pipeline-opt-head"><span>Prompt-Briefing</span></div>
        <div className="pipeline-segmented pipeline-opt-seg" role="radiogroup" aria-label="Prompt-Briefing">
          {BRIEFING_OPTIONS.map((opt) => <button key={opt.id} type="button" role="radio"
            aria-checked={briefingMode === opt.id} disabled={disabled}
            onClick={() => update({ briefingMode: opt.id })}>{opt.label}</button>)}
        </div>
        <p className="pipeline-opt-hint">{BRIEFING_OPTIONS.find((opt) => opt.id === briefingMode)?.hint}</p>
      </div>}
      <div className="pipeline-opt-grid">
        {mode === 'image' && models.length > 1 && <label className="pipeline-opt-field">
          <span>Briefing-Modell</span>
          <span className="pipeline-select">
            <select value={agent.model} disabled={disabled} aria-label="Modell" onChange={(event) => setAgent({ model: event.currentTarget.value })}>
              {models.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
            </select>
            <Icon name="chevron" size={12} className="pipeline-select-chevron" />
          </span>
        </label>}
        <label className="pipeline-opt-field">
          <span>Denkaufwand</span>
          <span className="pipeline-select">
            <select value={agent.effort} disabled={disabled} aria-label="Denkaufwand"
              onChange={(event) => { const effort = event.currentTarget.value; if (isAgentEffort(effort)) setAgent({ effort }) }}>
              {efforts.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
            </select>
            <Icon name="chevron" size={12} className="pipeline-select-chevron" />
          </span>
        </label>
      </div>
      <div className="pipeline-opt-switches">
        <button type="button" className="pipeline-opt-switch" role="switch" aria-checked={memory} disabled={disabled}
          onClick={() => update(memory ? { memory: false, session: null } : { memory: true })}>
          <Icon name="branch" size={13} />
          <span><b>Gedächtnis</b><small>{continues ? `Sitzung aktiv (${session.runs} ${session.runs === 1 ? 'Lauf' : 'Läufe'})` : 'Folgeprompts verfeinern das letzte Ergebnis'}</small></span>
          <i className="pipeline-switch-pill" data-on={memory || undefined} />
        </button>
        {continues && <button type="button" className="pipeline-opt-reset" disabled={disabled}
          onClick={() => update({ session: null })}>Sitzung zurücksetzen (neu starten)</button>}
        <button type="button" className="pipeline-opt-switch" role="switch" aria-checked={selfCheck} disabled={disabled}
          onClick={() => update({ selfCheck: !selfCheck })}>
          <Icon name="eye" size={13} />
          <span><b>{mode === 'svg' ? 'Visuelle SVG-Prüfung' : 'Qualitätskontrolle'}</b><small>{mode === 'svg'
            ? 'Rendert jedes SVG (groß, 64 & 24 px) und lässt den Agenten optisch nachbessern'
            : 'Prüft Bilder gegen Briefing & Anti-Slop-Kriterien und korrigiert bei Bedarf'}</small></span>
          <i className="pipeline-switch-pill" data-on={selfCheck || undefined} />
        </button>
      </div>
    </div>}
  </div>
}
