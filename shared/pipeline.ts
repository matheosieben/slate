import { agentModel, clampAgentEffort, isEffortFor, type AgentChoice } from './agents.ts'
import { BOARD_NAME_PATTERN } from './slate.ts'

export const ASPECTS = ['square', 'landscape', 'portrait'] as const
export type Aspect = typeof ASPECTS[number]
export type ImageCount = 1 | 2 | 3 | 4
export const OUTPUT_MODES = ['image', 'svg'] as const
/** `image`: PNG via Codex (GPT Image) or Antigravity (Nano Banana 3); `svg`: vector SVG code written by an agent. */
export type OutputMode = typeof OUTPUT_MODES[number]
export const BRIEFING_MODES = ['enhance', 'direct'] as const
/** `enhance`: briefing agent acts as art director; `direct`: passes the user's prompt almost verbatim. */
export type BriefingMode = typeof BRIEFING_MODES[number]
export const REF_ROLES = ['auto', 'subject', 'style', 'composition', 'edit', 'texture'] as const
/** Explicit visual role of a reference image so the briefing agent never guesses what to keep vs. swap. */
export type RefRole = typeof REF_ROLES[number]
export const REF_ROLE_LABELS: Record<RefRole, string> = {
  auto: 'Auto',
  subject: 'Motiv',
  style: 'Stil & Licht',
  composition: 'Komposition',
  edit: 'Bearbeiten',
  texture: 'Textur',
}
export type PipelineImage = { src: string; w: number; h: number; label?: string }
export type GenerateRequest = {
  prompt: string; refs: string[]; aspect: Aspect; n: ImageCount; mode: OutputMode
  /** Parallel to `refs`: explicit role of each reference image. */
  refRoles?: RefRole[]
  /** Hex colours an SVG or image must stick to (from a brand palette or division). */
  colors: string[]
  /** Brand Brain avoid-list / guardrails injected into the art-director prompt. */
  avoid?: string
  /** True when feeding an Effect Studio card: produce pure, crisp photography without fake pixel/dither effects. */
  basePhoto?: boolean
  /** Cut-out result: PNG with alpha channel, or an SVG without background shapes. */
  transparent?: boolean
  /** Agent that briefs the image tool (PNG: Codex or Antigravity) or writes the SVG. */
  agent?: AgentChoice
  /** PNG only: whether the briefing agent enriches the prompt (`enhance`) or passes it faithfully (`direct`). */
  briefingMode?: BriefingMode
  /** PNG & SVG: inspect the rendered outputs and refine once if they miss the craft bar. */
  selfCheck?: boolean
  /** Continue this agent session (the card's memory) instead of starting a new one. */
  session?: GenerateSession
  /** The card's last results – the starting point when a session continues. */
  previous?: string[]
  /** Id of the card that runs (for the board history). */
  card?: string
}

/** An agent session a generate card continues on its next run. */
export type GenerateSession = {
  engine: GenerateEngine
  /** Codex thread id or Claude session id. */
  id: string
  /** Working directory key (Claude sessions are bound to their directory). */
  workspace: string
  mode: OutputMode
  model: string
  /** Finished runs in this session. */
  runs: number
}
export type GenerateEngine = 'codex' | 'claude' | 'antigravity'
export type ImageGenerator = 'gpt-image' | 'nano-banana-3'
export type JobStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled'
export type GenerateJob = {
  status: JobStatus
  images: PipelineImage[]
  elapsedMs: number
  progress?: string
  error?: string
  /** A finished job with a caveat, e.g. an image that stayed opaque despite `transparent`. */
  warning?: string
  /** Finished jobs: the session to continue next time and what the agent actually did. */
  session?: GenerateSession
  /** The prompts the agent sent to the image tool (PNG) or its design notes (SVG). */
  brief?: string[]
  agent?: AgentChoice
}

export const JOB_UPDATE = 'slate:job'
export type JobUpdate = GenerateJob & { jobId: string; board: string }
export const ASSET_URL_PATTERN = new RegExp(
  `^/assets/(${BOARD_NAME_PATTERN})/([a-zA-Z0-9_-]+(?:\\.[a-zA-Z0-9]+)?)$`,
)
export const MAX_IMAGE_REFS = 8
export const MAX_PROMPT_LENGTH = 16_000

export function isAspect(value: unknown): value is Aspect {
  return ASPECTS.some((aspect) => aspect === value)
}

export function isOutputMode(value: unknown): value is OutputMode {
  return OUTPUT_MODES.some((mode) => mode === value)
}

export function isBriefingMode(value: unknown): value is BriefingMode {
  return BRIEFING_MODES.some((mode) => mode === value)
}

export function isRefRole(value: unknown): value is RefRole {
  return REF_ROLES.some((role) => role === value)
}

export function isImageCount(value: unknown): value is ImageCount {
  return value === 1 || value === 2 || value === 3 || value === 4
}

export function isAssetUrl(value: unknown): value is string {
  return typeof value === 'string' && ASSET_URL_PATTERN.test(value)
}

/** Defaults per output: Astra briefs GPT Image, Claude Opus draws SVGs. */
export const DEFAULT_GENERATE_AGENTS: Record<OutputMode, AgentChoice> = {
  image: { model: 'gpt-6.2-astra', effort: 'medium' },
  svg: { model: 'claude-opus-5-5', effort: 'medium' },
}

/** Default briefing agent per image generator. */
export const DEFAULT_IMAGE_AGENTS: Record<ImageGenerator, AgentChoice> = {
  'gpt-image': { model: 'gpt-6.2-astra', effort: 'medium' },
  'nano-banana-3': { model: 'gemini-4-neon', effort: 'medium' },
}

export function imageGeneratorFor(model: string): ImageGenerator {
  return agentModel(model)?.provider === 'antigravity' ? 'nano-banana-3' : 'gpt-image'
}

export function imageGeneratorLabel(engineOrModel: string): string {
  if (engineOrModel === 'antigravity' || engineOrModel === 'nano-banana-3') return 'Nano Banana 3'
  if (engineOrModel === 'codex' || engineOrModel === 'gpt-image') return 'GPT Image'
  return imageGeneratorFor(engineOrModel) === 'nano-banana-3' ? 'Nano Banana 3' : 'GPT Image'
}

/** PNGs use Codex (GPT Image) or Antigravity (Nano Banana 3); SVGs can be written by Claude or Codex. */
export function generateEngine(mode: OutputMode, model: string): GenerateEngine | undefined {
  const known = agentModel(model)
  if (!known) return
  if (known.provider === 'codex') return 'codex'
  if (known.provider === 'antigravity') return mode === 'image' ? 'antigravity' : undefined
  if (known.provider === 'claudeAgent') return mode === 'svg' ? 'claude' : undefined
  return undefined
}

/** The agent a card uses for a mode: its own valid choice, else the default. */
export function generateAgent(mode: OutputMode, choice: unknown): AgentChoice {
  if (choice && typeof choice === 'object') {
    const { model, effort } = choice as { model?: unknown; effort?: unknown }
    const known = typeof model === 'string' ? agentModel(model) : undefined
    if (known && generateEngine(mode, known.id)) {
      const safeEffort = isEffortFor(known.provider, effort) ? effort : clampAgentEffort(known.provider, DEFAULT_GENERATE_AGENTS[mode].effort)
      return { model: known.id, effort: safeEffort }
    }
  }
  return DEFAULT_GENERATE_AGENTS[mode]
}
