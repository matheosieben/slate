/**
 * Models an agent card or a new chat can start a T3 thread with – the same choice as T3's own model
 * picker: provider, model and reasoning effort. The server only accepts these ids and turns them into
 * `t3 thread start --provider … --model … --option …` flags; the client never sends raw flags.
 */

export type AgentProvider = 'claudeAgent' | 'codex' | 'antigravity'
export type AgentEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export type AgentModel = {
  id: string
  /** Full name, e.g. „GPT-6.2 Sol“. */
  label: string
  /** How the agent is called on the card and in notes („Claude“, „Sol“, „Neon“). */
  name: string
  provider: AgentProvider
}

export const AGENT_PROVIDERS: Record<AgentProvider, { label: string; effortOption: string; efforts: readonly AgentEffort[] }> = {
  claudeAgent: { label: 'Claude', effortOption: 'effort', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  codex: { label: 'Codex', effortOption: 'reasoningEffort', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  antigravity: { label: 'Antigravity', effortOption: 'thought_level', efforts: ['low', 'medium', 'high', 'xhigh'] },
}

export const AGENT_MODELS: AgentModel[] = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', name: 'Claude', provider: 'claudeAgent' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', name: 'Claude', provider: 'claudeAgent' },
  { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', name: 'Sol', provider: 'codex' },
  { id: 'gpt-6.2-astra', label: 'GPT-6.2 Astra', name: 'Astra', provider: 'codex' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon', name: 'Neon', provider: 'antigravity' },
]

export const AGENT_EFFORTS: { id: AgentEffort; label: string }[] = [
  { id: 'low', label: 'Niedrig' },
  { id: 'medium', label: 'Mittel' },
  { id: 'high', label: 'Hoch' },
  { id: 'xhigh', label: 'Sehr hoch' },
  { id: 'max', label: 'Max' },
]

export type AgentChoice = { model: string; effort: AgentEffort }

export const DEFAULT_AGENT: AgentChoice = { model: 'claude-opus-5-5', effort: 'high' }
/** Codex default when only the provider is known. */
export const DEFAULT_CODEX_MODEL = 'gpt-6.2-sol'

export const agentModel = (id: unknown) => AGENT_MODELS.find((model) => model.id === id)
export const isAgentEffort = (value: unknown): value is AgentEffort => AGENT_EFFORTS.some((effort) => effort.id === value)
export const effortLabel = (effort: AgentEffort) => AGENT_EFFORTS.find((entry) => entry.id === effort)?.label ?? effort

/** Efforts supported by a provider (Antigravity's thought_level stops at xhigh). */
export function agentEfforts(provider?: AgentProvider) {
  if (!provider) return AGENT_EFFORTS
  const allowed = AGENT_PROVIDERS[provider].efforts
  return AGENT_EFFORTS.filter((entry) => allowed.includes(entry.id))
}

export function isEffortFor(provider: AgentProvider, value: unknown): value is AgentEffort {
  return isAgentEffort(value) && AGENT_PROVIDERS[provider].efforts.includes(value)
}

/** Keeps an effort when supported by the provider, else clamps to the nearest supported level. */
export function clampAgentEffort(provider: AgentProvider, effort: AgentEffort): AgentEffort {
  const allowed = AGENT_PROVIDERS[provider].efforts
  if (allowed.includes(effort)) return effort
  const index = AGENT_EFFORTS.findIndex((entry) => entry.id === effort)
  for (let i = index - 1; i >= 0; i--) {
    if (allowed.includes(AGENT_EFFORTS[i].id)) return AGENT_EFFORTS[i].id
  }
  return allowed[0] ?? DEFAULT_AGENT.effort
}

/** Earlier cards stored 'claude' | 'astra'; short aliases also work from CLI/MCP. */
const LEGACY: Record<string, string> = {
  claude: DEFAULT_AGENT.model,
  astra: 'gpt-6.2-astra',
  'gpt-image': 'gpt-6.2-astra',
  sol: DEFAULT_CODEX_MODEL,
  codex: DEFAULT_CODEX_MODEL,
  antigravity: 'gemini-4-neon',
  neon: 'gemini-4-neon',
  'nano-banana': 'gemini-4-neon',
  'nano-banana-3': 'gemini-4-neon',
  nanobanana: 'gemini-4-neon',
}

/** Resolves a model id or legacy alias to its catalog entry. */
export const resolveAgentModel = (id: unknown) => agentModel(typeof id === 'string' ? LEGACY[id] ?? id : id)

/** A valid choice or null – for requests from the outside (server, CLI). */
export function parseAgentChoice(value: unknown): AgentChoice | null {
  if (typeof value === 'string') {
    const model = resolveAgentModel(value)
    return model ? { model: model.id, effort: clampAgentEffort(model.provider, DEFAULT_AGENT.effort) } : null
  }
  if (!value || typeof value !== 'object') return null
  const { model, effort } = value as { model?: unknown; effort?: unknown }
  const known = resolveAgentModel(model)
  if (!known || (effort !== undefined && !isEffortFor(known.provider, effort))) return null
  return { model: known.id, effort: effort ?? clampAgentEffort(known.provider, DEFAULT_AGENT.effort) }
}

/** Always a choice – for stored values (shape meta, browser storage) that may be old or broken. */
export function agentChoice(value: unknown): AgentChoice {
  const parsed = parseAgentChoice(value)
  if (parsed) return parsed
  if (value && typeof value === 'object') {
    const { model, effort } = value as { model?: unknown; effort?: unknown }
    const known = resolveAgentModel(model)
    if (known) return { model: known.id, effort: isAgentEffort(effort) ? clampAgentEffort(known.provider, effort) : DEFAULT_AGENT.effort }
  }
  return DEFAULT_AGENT
}

export function agentFlags({ model, effort }: AgentChoice) {
  const known = agentModel(model)
  if (!known) throw new Error(`Unbekanntes Modell: ${model}`)
  const safeEffort = clampAgentEffort(known.provider, effort)
  return ['--provider', known.provider, '--model', known.id, '--option', `${AGENT_PROVIDERS[known.provider].effortOption}=${safeEffort}`]
}

/** Display data for a thread's model (T3 reports provider instance and model slug). */
export function threadAgent(provider: string, model: string): AgentModel {
  const known = agentModel(model)
  if (known && (!provider || known.provider === provider)) return known
  const resolved: AgentProvider = provider === 'codex' || provider === 'antigravity' ? provider : 'claudeAgent'
  const fallback = AGENT_PROVIDERS[resolved].label
  if (known) return { ...known, provider: resolved }
  return { id: model, label: model || fallback, name: fallback, provider: resolved }
}
