import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants, existsSync } from 'node:fs'
import { copyFile, lstat, mkdir, open, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import {
  ASSET_URL_PATTERN, MAX_IMAGE_REFS, MAX_PROMPT_LENGTH, generateAgent, generateEngine, isAspect, isAssetUrl, isBriefingMode, isImageCount, isOutputMode, isRefRole,
  type Aspect, type GenerateEngine, type GenerateRequest, type GenerateSession, type JobUpdate, type PipelineImage,
} from '../shared/pipeline.ts'
import { agentModel, isEffortFor } from '../shared/agents.ts'
import { isBoardName } from '../shared/slate.ts'
import { removeFlatBackground, transparentShare } from '../shared/cutout.ts'
import { HttpError, isObject, methodNotAllowed, readBytes, sendJson } from './http.ts'
import { decodePng, encodePng } from './png.ts'
import { agentVersion, checkLogin, runAntigravity, runClaude, runCodex, sessionExists, type AgentRun } from './generateAgents.ts'
import { antigravityPrompt, codexPrompt, svgPrompt, svgSelfCheckPrompt, svgSizes } from './generatePrompts.ts'
import { renderSvgReviewSheet } from './svgReview.ts'

const exec = promisify(execFile)

const TIMEOUT_MINUTES = 5
const EXTRA_IMAGE_MINUTES = 3
const JOB_RETENTION_MS = 60 * 60_000
/** Working directories of card sessions; Claude sessions only resume in the same directory. */
const WORKSPACES = join(tmpdir(), 'slate-generate')
const WORKSPACE_RETENTION_MS = 30 * 86_400_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const imageExtensions = new Set(['.png', '.jpeg', '.jpg', '.webp', '.gif', '.avif', '.apng', '.svg'])
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const MAX_SVG_BYTES = 2 * 1024 * 1024

interface Job {
  update: JobUpdate
  input: GenerateRequest
  abort: AbortController
  started?: number
  ended?: number
}

async function readGenerateRequest(request: IncomingMessage): Promise<GenerateRequest> {
  if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new HttpError(415, 'Erwartet application/json.')
  }
  const body = await readBytes(request, 128 * 1024)
  let input: unknown
  try {
    input = JSON.parse(body.toString('utf8'))
  } catch {
    throw new HttpError(400, 'Ungültiges JSON.')
  }
  if (!isObject(input) || typeof input.prompt !== 'string' || !input.prompt.trim() || input.prompt.length > MAX_PROMPT_LENGTH) {
    throw new HttpError(400, `Der Prompt muss zwischen 1 und ${MAX_PROMPT_LENGTH} Zeichen lang sein.`)
  }
  if (!Array.isArray(input.refs) || input.refs.length > MAX_IMAGE_REFS || !input.refs.every(isAssetUrl)) {
    throw new HttpError(400, `Es sind bis zu ${MAX_IMAGE_REFS} lokale Referenzbilder erlaubt.`)
  }
  if (!isAspect(input.aspect) || !isImageCount(input.n)) {
    throw new HttpError(400, 'Ungültiges Format oder ungültige Bildanzahl.')
  }
  const mode = input.mode ?? 'image'
  if (!isOutputMode(mode)) throw new HttpError(400, 'Ungültiger Ausgabemodus (image oder svg).')
  const colors = input.colors ?? []
  if (!Array.isArray(colors) || colors.length > 32 || !colors.every((color) => typeof color === 'string' && /^#[0-9A-F]{6}$/i.test(color))) {
    throw new HttpError(400, 'Farben müssen Hexwerte wie #0F172A sein.')
  }
  if (input.transparent !== undefined && typeof input.transparent !== 'boolean') throw new HttpError(400, 'transparent muss true oder false sein.')
  if (input.selfCheck !== undefined && typeof input.selfCheck !== 'boolean') throw new HttpError(400, 'selfCheck muss true oder false sein.')
  if (input.briefingMode !== undefined && !isBriefingMode(input.briefingMode)) {
    throw new HttpError(400, 'briefingMode muss enhance oder direct sein.')
  }
  if (input.agent !== undefined) {
    const agent = isObject(input.agent) ? input.agent : {}
    const known = typeof agent.model === 'string' ? agentModel(agent.model) : undefined
    if (!known || !generateEngine(mode, known.id) || !isEffortFor(known.provider, agent.effort)) {
      throw new HttpError(400, mode === 'image' ? 'Bilder brauchen ein Codex- oder Antigravity-Modell und einen gültigen Effort.' : 'Ungültiges Modell oder ungültiger Effort.')
    }
  }
  const previous = input.previous ?? []
  if (!Array.isArray(previous) || previous.length > 4 || !previous.every(isAssetUrl)) throw new HttpError(400, 'Ungültige vorherige Ergebnisse.')
  if (input.card !== undefined && (typeof input.card !== 'string' || !/^shape:[\w-]{1,64}$/.test(input.card))) throw new HttpError(400, 'Ungültige Karten-ID.')
  const refRoles = Array.isArray(input.refRoles) ? input.refRoles.slice(0, input.refs.length).map((role) => isRefRole(role) ? role : 'auto') : undefined
  const avoid = typeof input.avoid === 'string' && input.avoid.trim() ? input.avoid.trim().slice(0, 1200) : undefined
  const basePhoto = input.basePhoto === true ? true : undefined
  return {
    prompt: input.prompt, refs: input.refs, aspect: input.aspect, n: input.n, mode, colors, transparent: input.transparent === true,
    ...(refRoles?.length ? { refRoles } : {}), ...(avoid ? { avoid } : {}), ...(basePhoto ? { basePhoto } : {}),
    agent: generateAgent(mode, input.agent), briefingMode: isBriefingMode(input.briefingMode) ? input.briefingMode : 'enhance',
    selfCheck: input.selfCheck === true, session: readSession(input.session), previous,
    ...(typeof input.card === 'string' ? { card: input.card } : {}),
  }
}

/** A session the card wants to continue; anything malformed simply starts a new one. */
function readSession(value: unknown): GenerateSession | undefined {
  if (!isObject(value)) return
  const { engine, id, workspace, mode, model, runs } = value
  if ((engine !== 'codex' && engine !== 'claude' && engine !== 'antigravity') || typeof id !== 'string' || !UUID.test(id) || typeof workspace !== 'string' ||
    !UUID.test(workspace) || !isOutputMode(mode) || typeof model !== 'string' || typeof runs !== 'number' || !Number.isInteger(runs) || runs < 0) return
  return { engine, id, workspace, mode, model, runs }
}

/** Removes per-run files from a session workspace (the session itself stays). */
async function clearWorkspace(cwd: string) {
  for (const name of await readdir(cwd).catch(() => [] as string[])) {
    if (/^out-\d+\.(png|jpe?g|webp|svg)$/.test(name) || name === 'review-sheet.png' || name === 'refs' || name === 'previous') {
      await rm(join(cwd, name), { recursive: true, force: true })
    }
  }
}

/** Copies files into the workspace (Claude may only read inside it) and returns their relative paths. */
async function stage(cwd: string, folder: string, files: string[]) {
  if (!files.length) return []
  await mkdir(join(cwd, folder), { recursive: true })
  return Promise.all(files.map(async (file, i) => {
    const name = `${folder}/${i + 1}${extname(file).toLowerCase()}`
    await copyFile(file, join(cwd, name))
    return name
  }))
}

async function pruneWorkspaces() {
  const oldest = Date.now() - WORKSPACE_RETENTION_MS
  for (const name of await readdir(WORKSPACES).catch(() => [] as string[])) {
    const path = join(WORKSPACES, name)
    const info = await stat(path).catch(() => undefined)
    if (info && info.mtimeMs < oldest) await rm(path, { recursive: true, force: true }).catch(() => {})
  }
}

async function resolveReference(directory: string, url: string) {
  const match = ASSET_URL_PATTERN.exec(url)
  if (!match || !imageExtensions.has(extname(match[2]).toLowerCase())) {
    throw new HttpError(400, `Ungültiges Referenzbild ${url}`)
  }
  const file = join(directory, match[1], match[2])
  try {
    const [root, path, info] = await Promise.all([realpath(directory), realpath(file), lstat(file)])
    if (!info.isFile() || relative(root, path) !== `${match[1]}${sep}${match[2]}`) throw new Error('Invalid asset path')
    return path
  } catch {
    throw new HttpError(400, `Referenzbild fehlt oder ist ungültig: ${url}`)
  }
}

/** Ensures `out-<i>.png` is a real PNG (converting JPEG/WebP output via macOS `sips` if needed). */
async function preparePng(cwd: string, index: number) {
  const target = join(cwd, `out-${index}.png`)
  const found = [target, ...['jpg', 'jpeg', 'webp'].map((ext) => join(cwd, `out-${index}.${ext}`))].find((file) => existsSync(file))
  if (!found) return target
  const handle = await open(found, constants.O_RDONLY | constants.O_NOFOLLOW)
  const header = Buffer.alloc(8)
  try { await handle.read(header, 0, header.length, 0) } finally { await handle.close() }
  if (found === target && header.equals(pngSignature)) return target
  const converted = join(cwd, `out-${index}.converted.png`)
  await exec('/usr/bin/sips', ['-s', 'format', 'png', found, '--out', converted], { timeout: 15_000 })
  await copyFile(converted, target)
  await rm(converted, { force: true }).catch(() => {})
  return target
}

async function pngSize(file: string) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const header = Buffer.alloc(24)
    const { bytesRead } = await handle.read(header, 0, header.length, 0)
    const w = header.readUInt32BE(16)
    const h = header.readUInt32BE(20)
    if (bytesRead !== header.length || !header.subarray(0, 8).equals(pngSignature) ||
      header.toString('ascii', 12, 16) !== 'IHDR' || !w || !h) {
      throw new Error('Ungültige PNG-Datei.')
    }
    return { w, h }
  } finally {
    await handle.close()
  }
}

/** Checks agent-written SVG code and returns its size; rejects active or external content. */
async function readSvg(file: string, aspect: Aspect) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW)
  let content: string
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.size > MAX_SVG_BYTES) throw new Error('SVG fehlt oder ist zu groß.')
    content = await readFile(handle, 'utf8')
  } finally {
    await handle.close()
  }
  const body = content.replace(/^\uFEFF/, '').replace(/<\?xml[^>]*\?>/, '').replace(/<!--[\s\S]*?-->/g, '').trim()
  if (!/^<svg[\s>]/i.test(body) || !/<\/svg>\s*$/i.test(body)) throw new Error('Keine gültige SVG-Datei.')
  if (/<script|<foreignObject|<image[\s>]|<iframe|\son[a-z]+\s*=|javascript:|(?:href|src)\s*=\s*["']\s*(?:https?:|\/\/|data:(?!image\/))/i.test(body)) {
    throw new Error('Die SVG enthält aktive oder externe Inhalte.')
  }
  const viewBox = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(body)
  const fallback = svgSizes[aspect]
  const w = viewBox ? Number(viewBox[1]) : fallback.w
  const h = viewBox ? Number(viewBox[2]) : fallback.h
  const scale = w > 0 && h > 0 ? Math.max(fallback.w, fallback.h) / Math.max(w, h) : 1
  return w > 0 && h > 0 ? { w: Math.round(w * scale), h: Math.round(h * scale) } : fallback
}

type AlphaCheck = { alpha: 'native' | 'cutout' | 'missing'; data?: Buffer; reason?: string }

/** A PNG that should be transparent: keeps real alpha, else cuts out a flat background locally. */
async function ensureTransparent(file: string): Promise<AlphaCheck> {
  try {
    const image = decodePng(await readFile(file))
    if (transparentShare(image.data, image.w, image.h) >= 0.005) return { alpha: 'native' }
    const result = removeFlatBackground(image.data, image.w, image.h)
    if (!result.ok) return { alpha: 'missing', reason: result.reason }
    return { alpha: 'cutout', data: encodePng(image) }
  } catch (error) {
    return { alpha: 'missing', reason: error instanceof Error ? error.message : String(error) }
  }
}

export function createGeneration(directory: string, publish: (update: JobUpdate) => void, onFinished?: (board: string) => void) {
  const jobs = new Map<string, Job>()
  const queue: Job[] = []
  /** One active job per engine so Codex (GPT Image) and Antigravity (Nano Banana 3) run truly in parallel. */
  const activeByEngine = new Map<GenerateEngine, { job: Job; promise: Promise<void> }>()
  let closed = false
  void pruneWorkspaces()

  function engineOf(input: GenerateRequest): GenerateEngine {
    const agent = generateAgent(input.mode, input.agent)
    return generateEngine(input.mode, agent.model) ?? 'codex'
  }

  function snapshot(job: Job): JobUpdate {
    const elapsedMs = job.started === undefined ? 0 : (job.ended ?? Date.now()) - job.started
    return { ...job.update, elapsedMs }
  }

  function update(job: Job, changes: Partial<JobUpdate>) {
    Object.assign(job.update, changes)
    if (['done', 'error', 'cancelled'].includes(job.update.status)) job.ended = Date.now()
    if (!closed) publish(snapshot(job))
  }

  function prune() {
    const oldest = Date.now() - JOB_RETENTION_MS
    for (const [id, job] of jobs) if (job.ended !== undefined && job.ended < oldest) jobs.delete(id)
  }

  async function execute(job: Job) {
    const { signal } = job.abort
    const { input } = job
    const published: string[] = []
    let cwd: string | undefined
    job.started = Date.now()
    const agent = generateAgent(input.mode, input.agent)
    const engine = generateEngine(input.mode, agent.model) ?? 'codex'
    const label = engine === 'claude' ? 'Claude' : engine === 'antigravity' ? 'Antigravity' : 'Codex'
    const timeoutMinutes = TIMEOUT_MINUTES + (input.mode === 'image' ? (input.n - 1) * EXTRA_IMAGE_MINUTES : 0) + (input.selfCheck ? 2 : 0)
    const timeout = setTimeout(() => job.abort.abort(new Error(`${label} hat das Zeitlimit von ${timeoutMinutes} Min. erreicht.`)), timeoutMinutes * 60_000)
    update(job, { status: 'running', progress: `${label} wird gestartet …` })
    try {
      const refs = await Promise.all(input.refs.map((url) => resolveReference(directory, url)))
      await checkLogin(engine)
      let session = input.session
      if (session && (session.engine !== engine || session.mode !== input.mode || session.model !== agent.model ||
        !await sessionExists(engine, session.id))) session = undefined
      const continuing = !!session
      const previous = continuing ? await Promise.all((input.previous ?? []).map((url) => resolveReference(directory, url))) : []
      const workspace = session?.workspace ?? randomUUID()
      cwd = join(WORKSPACES, workspace)
      await mkdir(cwd, { recursive: true })
      await clearWorkspace(cwd)
      // Claude reads relative paths inside its workspace; Antigravity stages refs in cwd with absolute paths; Codex reads originals.
      const refPaths = engine === 'claude'
        ? await stage(cwd, 'refs', refs)
        : engine === 'antigravity'
          ? (await stage(cwd, 'refs', refs)).map((name) => join(cwd!, name))
          : refs
      const previousPaths = engine === 'claude'
        ? await stage(cwd, 'previous', previous)
        : engine === 'antigravity'
          ? (await stage(cwd, 'previous', previous)).map((name) => join(cwd!, name))
          : previous
      const prompt = input.mode === 'svg'
        ? svgPrompt(input, refPaths, previousPaths, continuing)
        : engine === 'antigravity'
          ? antigravityPrompt(input, refPaths, previousPaths, continuing)
          : codexPrompt(input, refPaths, previousPaths, continuing)
      const run: AgentRun = {
        engine, agent, cwd, prompt, images: engine === 'codex' ? refs : [], resume: session?.id, newSession: randomUUID(), signal,
        progress: (progress) => update(job, { progress }),
      }
      if (continuing) update(job, { progress: `${label} setzt die Sitzung fort …` })
      const runner = engine === 'claude' ? runClaude : engine === 'antigravity' ? runAntigravity : runCodex
      let [result, version] = await Promise.all([runner(run), agentVersion(engine)])
      // Visual self-check for SVG: render a real PNG contact sheet and let the agent inspect & polish its own paths.
      if (input.mode === 'svg' && input.selfCheck && !signal.aborted) {
        const svgNames = Array.from({ length: input.n }, (_, i) => `out-${i + 1}.svg`).filter((name) => existsSync(join(cwd!, name)))
        if (svgNames.length) {
          update(job, { progress: 'SVG wird gerendert & geprüft …' })
          const sheet = await renderSvgReviewSheet(cwd, svgNames)
          if (sheet && !signal.aborted) {
            const sheetRef = engine === 'claude' ? 'review-sheet.png' : sheet
            const review = await runner({
              ...run,
              prompt: svgSelfCheckPrompt(input.n, sheetRef),
              images: engine === 'codex' ? [sheet] : [],
              resume: result.session,
            }).catch(() => undefined)
            if (review) {
              result = { session: review.session || result.session, brief: [...result.brief, ...review.brief] }
            }
          }
        }
      }
      const nextSession: GenerateSession = { engine, id: result.session, workspace, mode: input.mode, model: agent.model, runs: (session?.runs ?? 0) + 1 }
      const images: PipelineImage[] = []
      const stamp = Math.max(Date.now(), lastStamp + 1)
      lastStamp = stamp
      const boardDirectory = join(directory, job.update.board)
      await mkdir(boardDirectory, { recursive: true })
      const root = await realpath(directory)
      if (await realpath(boardDirectory) !== join(root, job.update.board)) throw new Error('Ungültiger Asset-Ordner.')
      const durationMs = Date.now() - job.started
      const extension = input.mode === 'svg' ? 'svg' : 'png'
      const { session: _session, previous: _previous, ...request } = input
      const record = {
        ...request, durationMs, engine, agentVersion: version, session: result.session, sessionRun: nextSession.runs,
        ...(result.brief.length ? { brief: result.brief } : {}),
      }
      const cutOut = extension === 'png' && input.transparent
      let opaque = 0
      if (cutOut) update(job, { progress: 'Transparenz wird geprüft …' })
      for (let i = 1; i <= input.n; i++) {
        signal.throwIfAborted()
        const source = extension === 'png' ? await preparePng(cwd, i) : join(cwd, `out-${i}.${extension}`)
        const dimensions = await (extension === 'svg' ? readSvg(source, input.aspect) : pngSize(source)).catch((error: unknown) => {
          const reason = error instanceof Error && !/ENOENT/.test(error.message) ? ` (${error.message})` : ''
          throw new Error(`${label} hat kein gültiges out-${i}.${extension} ausgegeben${reason}.`, { cause: error })
        })
        const stem = `gen-${stamp}-${i}`
        const output = join(boardDirectory, `${stem}.${extension}`)
        const sidecar = join(boardDirectory, `${stem}.json`)
        const checked = cutOut ? await ensureTransparent(source) : undefined
        if (checked?.data) await writeFile(output, checked.data, { flag: 'wx' })
        else await copyFile(source, output, constants.COPYFILE_EXCL)
        published.push(output)
        if (checked?.alpha === 'missing') opaque++
        const alpha = checked ? { alpha: checked.alpha, ...(checked.reason ? { alphaNote: checked.reason } : {}) } : {}
        await writeFile(sidecar, `${JSON.stringify({ ...record, ...alpha }, null, 2)}\n`, { flag: 'wx' })
        published.push(sidecar)
        images.push({ src: `/assets/${job.update.board}/${stem}.${extension}`, ...dimensions })
      }
      signal.throwIfAborted()
      // The card shows the part before „ – “; the rest says how to fix it.
      const warning = opaque ? `${opaque === input.n ? (opaque === 1 ? 'Nicht transparent' : 'Alle nicht transparent') : `${opaque} von ${input.n} nicht transparent`} – Ergebnis platzieren und „Freistellen“ nutzen.` : undefined
      update(job, {
        status: 'done', images, progress: undefined, session: nextSession, brief: result.brief, agent, ...(warning ? { warning } : {}),
      })
      onFinished?.(job.update.board)
    } catch (error) {
      await Promise.allSettled(published.map((path) => rm(path, { force: true })))
      if (job.update.status !== 'cancelled') {
        const message = error instanceof Error ? error.message : String(error)
        update(job, { status: 'error', error: message.slice(0, 2000), progress: undefined })
      }
    } finally {
      clearTimeout(timeout)
      if (cwd) await clearWorkspace(cwd)
    }
  }

  let lastStamp = 0
  function drain() {
    if (closed) return
    for (let i = 0; i < queue.length; ) {
      const candidate = queue[i]
      const engine = engineOf(candidate.input)
      if (activeByEngine.has(engine)) { i++; continue }
      queue.splice(i, 1)
      const promise = execute(candidate).finally(() => {
        activeByEngine.delete(engine)
        drain()
      })
      activeByEngine.set(engine, { job: candidate, promise })
    }
  }

  function cancel(job: Job) {
    if (job.ended !== undefined) return
    const i = queue.indexOf(job)
    if (i !== -1) queue.splice(i, 1)
    update(job, { status: 'cancelled', progress: undefined })
    job.abort.abort(new Error('Generierung abgebrochen.'))
  }

  async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    prune()
    const [key, id, action, extra] = path.split('/')
    if (key === 'jobs' && id) {
      const job = jobs.get(id)
      if (!job || extra !== undefined || (action && action !== 'cancel')) throw new HttpError(404, 'Auftrag nicht gefunden.')
      if (action === 'cancel') {
        if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
        cancel(job)
      } else if (request.method !== 'GET') return methodNotAllowed(response, 'GET')
      return sendJson(response, 200, snapshot(job))
    }
    if (id !== undefined || !isBoardName(key)) throw new HttpError(400, 'Ungültiger Board-Name.')
    if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
    const input = await readGenerateRequest(request)
    await Promise.all(input.refs.map((url) => resolveReference(directory, url)))
    if (closed) throw new HttpError(503, 'Slate wird beendet.')
    const jobId = randomUUID()
    const job: Job = {
      update: { status: 'queued', images: [], elapsedMs: 0, jobId, board: key },
      input,
      abort: new AbortController(),
    }
    jobs.set(jobId, job)
    queue.push(job)
    publish(snapshot(job))
    sendJson(response, 202, { jobId })
    drain()
  }

  return { handle, async close() {
    closed = true
    for (const job of [...queue]) cancel(job)
    for (const { job } of activeByEngine.values()) cancel(job)
    await Promise.allSettled([...activeByEngine.values()].map(({ promise }) => promise))
  } }
}
