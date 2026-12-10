import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { open, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { clampAgentEffort, type AgentChoice } from '../shared/agents.ts'
import type { GenerateEngine } from '../shared/pipeline.ts'
import { isObject } from './http.ts'

/**
 * The agent CLIs Slate generates with, all on the user's subscriptions (no API keys):
 * Codex (`codex exec`, ChatGPT login) briefs GPT Image or writes SVGs, Antigravity
 * (`agy -p`, Google subscription) briefs Nano Banana 3 via `image-generator`, and Claude Code
 * (`claude -p`, Claude login) writes SVGs. Sessions are kept so a card can continue its last run.
 */

const exec = promisify(execFile)
const codexBin = existsSync('/opt/homebrew/bin/codex') ? '/opt/homebrew/bin/codex' : 'codex'
const claudeBin = [join(homedir(), '.local/bin/claude'), '/opt/homebrew/bin/claude'].find((path) => existsSync(path)) ?? 'claude'
const agyBin = [join(homedir(), '.local/bin/agy'), '/opt/homebrew/bin/agy'].find((path) => existsSync(path)) ?? 'agy'
const codexHome = () => process.env.CODEX_HOME || join(homedir(), '.codex')
const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
const agyHome = () => join(homedir(), '.gemini', 'antigravity-cli')

export type AgentRun = {
  engine: GenerateEngine
  agent: AgentChoice
  cwd: string
  prompt: string
  /** Images attached to the prompt (Codex only; Claude reads files itself). */
  images: string[]
  /** Continue this session, else start a new one with `newSession` (Claude) or a fresh thread (Codex). */
  resume?: string
  newSession: string
  signal: AbortSignal
  progress: (text: string) => void
}
export type AgentResult = { session: string; brief: string[] }

/** Subprocess environment without API credentials, so all CLIs use the subscription login. */
function agentEnv() {
  const env = { ...process.env }
  for (const key of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'OPENAI_BASE_URL', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN',
    'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT',
    'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_APPLICATION_CREDENTIALS']) delete env[key]
  return env
}

let codexVersion: Promise<string> | undefined
let agyVersion: Promise<string> | undefined
export function agentVersion(engine: GenerateEngine) {
  if (engine === 'claude') return exec(claudeBin, ['--version'], { env: agentEnv(), timeout: 5000 }).then(({ stdout }) => stdout.trim()).catch(() => 'unbekannt')
  if (engine === 'antigravity') {
    agyVersion ??= exec(agyBin, ['--version'], { env: agentEnv(), timeout: 5000 })
      .then(({ stdout }) => `agy ${stdout.trim()}`).catch(() => { agyVersion = undefined; return 'unbekannt' })
    return agyVersion
  }
  codexVersion ??= exec(codexBin, ['--version'], { env: agentEnv(), timeout: 5000 })
    .then(({ stdout }) => stdout.trim()).catch(() => { codexVersion = undefined; return 'unbekannt' })
  return codexVersion
}

export async function checkLogin(engine: GenerateEngine) {
  if (engine === 'claude') return // `claude -p` reports a missing login as its result.
  if (engine === 'antigravity') {
    const version = await exec(agyBin, ['--version'], { env: agentEnv(), timeout: 5000 }).catch(() => undefined)
    if (!version) throw new Error('Antigravity-CLI (agy) wurde nicht gefunden. Bitte lokal installieren und anmelden.')
    return
  }
  const status = await exec(codexBin, ['login', 'status'], { env: agentEnv(), timeout: 5000 }).catch(() => undefined)
  if (!status || !/Logged in using ChatGPT/i.test(status.stdout + status.stderr)) {
    throw new Error('Codex braucht einen aktiven ChatGPT-Login. Bitte lokal codex login ausführen.')
  }
}

function killTree(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
  try {
    process.kill(-child.pid, 'SIGKILL')
  } catch {
    child.kill('SIGKILL')
  }
}

/** Rollout file of a Codex thread (sessions/YYYY/MM/DD/rollout-…-<id>.jsonl), searched in the last 60 days. */
async function codexRollout(id: string) {
  const root = join(codexHome(), 'sessions')
  for (let day = 0; day < 60; day++) {
    const date = new Date(Date.now() - day * 86_400_000)
    const dir = join(root, String(date.getFullYear()), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0'))
    const name = (await readdir(dir).catch(() => [] as string[])).find((file) => file.endsWith(`-${id}.jsonl`))
    if (name) return join(dir, name)
  }
}

/** Claude stores sessions per working directory: projects/<escaped cwd>/<id>.jsonl. */
async function claudeTranscript(id: string) {
  const root = join(claudeHome(), 'projects')
  for (const dir of await readdir(root).catch(() => [] as string[])) {
    const file = join(root, dir, `${id}.jsonl`)
    if (existsSync(file)) return file
  }
}

/** Antigravity CLI stores conversations as SQLite files in ~/.gemini/antigravity-cli/conversations/<id>.db. */
function agyConversation(id: string) {
  const file = join(agyHome(), 'conversations', `${id}.db`)
  return existsSync(file) ? file : undefined
}

export async function sessionExists(engine: GenerateEngine, id: string) {
  if (engine === 'antigravity') return !!agyConversation(id)
  return !!(engine === 'codex' ? await codexRollout(id) : await claudeTranscript(id))
}

/** JS/JSON string literal of `prompt` in a tool call, e.g. `tools.image_gen__imagegen({prompt:"…"})`. */
function promptArgument(code: string) {
  const match = /\bprompt\s*[:=]\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/.exec(code)
  if (!match) return
  const literal = match[1]
  if (literal.startsWith('"')) {
    try { return JSON.parse(literal) as string } catch { /* fall through */ }
  }
  return literal.slice(1, -1).replace(/\\n/g, '\n').replace(/\\(.)/g, '$1')
}

/** The prompts Codex sent to the image tool in this run (rollout lines after `offset`). */
async function codexBriefs(file: string, offset: number) {
  const handle = await open(file, 'r')
  const briefs: string[] = []
  const pushUnique = (text: string) => {
    const clean = text.trim()
    if (clean && !briefs.includes(clean)) briefs.push(clean)
  }
  try {
    const { size } = await handle.stat()
    const buffer = Buffer.alloc(Math.max(0, size - offset))
    await handle.read(buffer, 0, buffer.length, offset)
    for (const line of buffer.toString('utf8').split('\n')) {
      if (!/image/i.test(line)) continue
      let event: unknown
      try { event = JSON.parse(line) } catch { continue }
      const payload = isObject(event) && isObject(event.payload) ? event.payload : undefined
      if (!payload) continue
      if (payload.type === 'custom_tool_call' && typeof payload.input === 'string' && /image_?gen/i.test(payload.input)) {
        // One code cell may call the tool several times (image_gen__imagegen or image_gen.imagegen or via variables).
        const calls = payload.input.split(/image_gen(?:__|\.)imagegen\s*\(/i)
        if (calls.length > 1) {
          for (const call of calls.slice(1)) {
            const prompt = promptArgument(call)
            if (prompt) pushUnique(prompt)
          }
        }
        if (!briefs.length) {
          for (const match of payload.input.matchAll(/\bprompt\s*[:=]\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g)) {
            const extracted = promptArgument(match[0])
            if (extracted && extracted.length > 20) pushUnique(extracted)
          }
        }
      } else if ((payload.type === 'function_call' || payload.type === 'mcp_tool_call') && typeof payload.name === 'string' && /image/i.test(payload.name)) {
        const rawArgs = typeof payload.arguments === 'string' ? payload.arguments : isObject(payload.arguments) ? JSON.stringify(payload.arguments) : ''
        if (rawArgs) {
          try {
            const args: unknown = JSON.parse(rawArgs)
            if (isObject(args) && typeof args.prompt === 'string') pushUnique(args.prompt)
          } catch { /* ignore */ }
        }
      }
    }
  } finally {
    await handle.close()
  }
  return briefs
}

function spawnAgent(command: string, args: string[], run: AgentRun, input: string | undefined,
  onEvent: (event: Record<string, unknown>) => void) {
  const { signal } = run
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { cwd: run.cwd, env: agentEnv(), detached: true, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] })
    const abort = () => killTree(child)
    signal.addEventListener('abort', abort, { once: true })
    let stderr = ''
    let failure = ''
    const lines = createInterface({ input: child.stdout! })
    child.stderr!.setEncoding('utf8').on('data', (chunk: string) => { stderr = (stderr + chunk).slice(-2000) })
    if (input !== undefined) child.stdin?.end(input)
    lines.on('line', (line) => {
      let event: unknown
      try { event = JSON.parse(line) } catch { return }
      if (!isObject(event) || signal.aborted) return
      try {
        onEvent(event)
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error)
      }
    })
    child.once('error', reject)
    child.once('close', (code) => {
      signal.removeEventListener('abort', abort)
      lines.close()
      const name = command === claudeBin ? 'Claude' : command === agyBin ? 'Antigravity' : 'Codex'
      if (signal.aborted) reject(signal.reason)
      else if (code === 0 && !failure) resolve()
      else reject(new Error(failure || stderr.trim() || `${name} wurde mit Status ${code} beendet.`))
    })
  })
}

export async function runCodex(run: AgentRun): Promise<AgentResult> {
  const { agent, resume } = run
  const rollout = resume ? await codexRollout(resume) : undefined
  const offset = rollout ? (await stat(rollout)).size : 0
  const shared = ['--skip-git-repo-check', '--ignore-user-config', '-m', agent.model, '-c', `model_reasoning_effort=${agent.effort}`, '--json',
    ...run.images.flatMap((file) => ['-i', file])]
  const args = resume
    ? ['-a', 'never', 'exec', 'resume', '-c', 'sandbox_mode="workspace-write"', ...shared, '--', resume, run.prompt]
    : ['-a', 'never', 'exec', '-s', 'workspace-write', ...shared, '--', run.prompt]
  let thread = resume ?? ''
  let writing = false
  await spawnAgent(codexBin, args, run, undefined, (event) => {
    if (event.type === 'thread.started' && typeof event.thread_id === 'string') thread = event.thread_id
    if (event.type === 'turn.started') run.progress('Codex arbeitet …')
    if ((event.type === 'item.started' || event.type === 'item.completed') && isObject(event.item)) {
      const { type, command } = event.item
      if (type === 'command_execution' && typeof command === 'string' && /\bcp\b/.test(command) && !writing) {
        writing = true
        run.progress('Dateien werden übernommen …')
      } else if (type === 'command_execution' && typeof command === 'string' && /imagegen/.test(command)) {
        run.progress('Briefing wird geschrieben …')
      }
    }
    if (event.type === 'turn.failed' && isObject(event.error) && typeof event.error.message === 'string') throw new Error(event.error.message)
  })
  if (!thread) throw new Error('Codex hat keine Sitzung gemeldet.')
  const file = rollout ?? await codexRollout(thread)
  const brief = file ? await codexBriefs(file, offset).catch(() => []) : []
  return { session: thread, brief }
}

export async function runClaude(run: AgentRun): Promise<AgentResult> {
  const { agent, resume } = run
  const args = ['-p', '--model', agent.model, '--effort', agent.effort, '--restricted', '--strict-mcp-config',
    '--tools', 'Read,Write,Edit,Glob', '--permission-mode', 'acceptEdits', '--output-format', 'stream-json', '--verbose',
    ...(resume ? ['--resume', resume] : ['--session-id', run.newSession])]
  let session = resume ?? run.newSession
  let notes = ''
  let writing = false
  await spawnAgent(claudeBin, args, run, run.prompt, (event) => {
    if (event.type === 'system' && typeof event.session_id === 'string') session = event.session_id
    if (event.type === 'system' && event.subtype === 'init') run.progress('Claude zeichnet …')
    if (event.type === 'assistant' && isObject(event.message) && Array.isArray(event.message.content)) {
      for (const part of event.message.content) {
        if (isObject(part) && part.type === 'tool_use' && (part.name === 'Write' || part.name === 'Edit') && !writing) {
          writing = true
          run.progress('SVG-Dateien werden geschrieben …')
        }
      }
    }
    if (event.type === 'result') {
      const text = typeof event.result === 'string' ? event.result.trim() : ''
      if (event.is_error === true) throw new Error(text || 'Claude hat den Auftrag abgebrochen.')
      notes = text
    }
  })
  return { session, brief: notes ? [notes] : [] }
}

export async function runAntigravity(run: AgentRun): Promise<AgentResult> {
  const { agent, resume } = run
  const effort = clampAgentEffort('antigravity', agent.effort)
  const args = [
    '--output-format', 'stream-json', '--model', agent.model, '--effort', effort,
    '--dangerously-skip-permissions', '--disable-slash-commands',
    ...(resume ? ['--resume', resume] : []),
    '-p', run.prompt,
  ]
  let session = resume ?? ''
  const brief: string[] = []
  let writing = false
  await spawnAgent(agyBin, args, run, undefined, (event) => {
    if (event.event === 'init') {
      if (typeof event.conversation_id === 'string') session = event.conversation_id
      run.progress('Antigravity arbeitet …')
    }
    if (event.event === 'step_update' && isObject(event.step_update)) {
      const step = event.step_update
      if (step.step_type === 'subagent' && step.tool_name === 'invoke_subagent' && isObject(step.subagent_info) && Array.isArray(step.subagent_info.subagents)) {
        for (const sub of step.subagent_info.subagents) {
          if (!isObject(sub) || sub.type_name !== 'image-generator') continue
          if (step.state === 'ACTIVE') run.progress('Nano Banana 3 generiert …')
          if (typeof sub.initial_prompt === 'string' && sub.initial_prompt.trim()) {
            const clean = sub.initial_prompt.trim()
            if (!brief.includes(clean)) brief.push(clean)
          }
        }
      } else if (step.step_type === 'tool' && step.tool_name === 'run_command' && isObject(step.tool_info) && isObject(step.tool_info.parameters)) {
        const command = step.tool_info.parameters.CommandLine
        if (typeof command === 'string' && (/\b(?:cp|sips)\b/.test(command) || /out-\d+\.png/.test(command)) && !writing) {
          writing = true
          run.progress('Dateien werden übernommen …')
        }
      }
    }
    if (event.event === 'result' && isObject(event.result)) {
      const result = event.result
      if (typeof result.conversation_id === 'string') session = result.conversation_id
      if (typeof result.status === 'string' && result.status !== 'SUCCESS') {
        const reason = typeof result.error === 'string' ? result.error : typeof result.response === 'string' ? result.response.trim() : ''
        throw new Error(reason || 'Antigravity hat den Auftrag abgebrochen.')
      }
    }
  })
  if (!session) throw new Error('Antigravity hat keine Sitzung gemeldet.')
  return { session, brief }
}
