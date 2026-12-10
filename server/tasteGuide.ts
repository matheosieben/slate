// Taste 2 on the server: creates a guide folder, builds its self-contained index.html from taste.json
// (template vendor/taste-guidelines, marks and own page HTML inlined) and checks it, including a
// headless render of every page. Data format: shared/tasteGuide.ts.
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { isBoardName } from '../shared/slate.ts'
import {
  checkTasteGuide, contentFromNotes, GUIDE_ATTRIBUTION, GUIDE_FILE, GUIDE_VERSION, guidePages, isCompactTaste, isGuideFile,
  parseTasteGuide, placeholderCount, type GuidePurpose, type TasteGuide,
} from '../shared/tasteGuide.ts'
import { tasteUrl } from '../shared/taste.ts'
import { assetFilename } from './assetPaths.ts'
import { HttpError, isMissing } from './http.ts'

type Where = { root: string; assets: string; board: string; slug: string; folder: string }

async function readSafe(file: string, max: number) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const info = await handle.stat()
    if (!info.isFile()) throw new Error('keine Datei')
    if (info.size > max) throw new Error(`größer als ${Math.round(max / 1024)} KB`)
    return await handle.readFile()
  } finally { await handle.close() }
}

async function writeAtomic(file: string, text: string) {
  const temp = `${file}.${randomUUID()}.tmp`
  try {
    await writeFile(temp, text, { flag: 'wx' })
    await rename(temp, file)
  } finally { await rm(temp, { force: true }) }
}

const isRealDirectory = (dir: string) => lstat(dir).then((info) => info.isDirectory(), () => false)

/**
 * Local path of a guide file: `/assets/<board>/<file>` or a path inside the taste folder. Every
 * directory on the way must be a real directory (no symlink out of assets/); the file itself is
 * opened with O_NOFOLLOW. The taste folder was checked by assetDirectory.
 */
async function localPath({ assets, folder }: Where, path: string) {
  if (!isGuideFile(path)) return undefined
  if (path.startsWith('/assets/')) {
    const [, , board, file] = path.split('/')
    if (!isBoardName(board) || !assetFilename.test(file) || !(await isRealDirectory(join(assets, board)))) return undefined
    return join(assets, board, file)
  }
  const parts = path.split('/')
  if (parts.length > 1 && !(await isRealDirectory(join(folder, parts[0])))) return undefined
  return join(folder, path)
}

/** The URL a page loads an image from; files in subfolders of the taste folder are not served. */
function servedUrl({ board, slug }: Where, path: string) {
  if (path.startsWith('/assets/')) return path
  return path.includes('/') ? undefined : `/assets/${board}/taste/${slug}/${path}`
}

/**
 * An SVG for inlining: no prolog, scripts, event handlers or foreignObject; ids get a prefix so
 * several marks on one page do not clash.
 */
export function cleanSvg(text: string, prefix: string) {
  let svg = text.replace(/<\?xml[\s\S]*?\?>/gi, '').replace(/<!DOCTYPE[\s\S]*?>/gi, '').replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '').replace(/<script\b[^>]*\/>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/((?:xlink:)?href\s*=\s*["'])\s*javascript:[^"']*/gi, '$1#')
  const start = svg.search(/<svg[\s>]/i)
  if (start < 0) return undefined
  svg = svg.slice(start, svg.toLowerCase().lastIndexOf('</svg>') + 6).trim()
  const ids = new Set([...svg.matchAll(/\sid\s*=\s*["']([^"']+)["']/g)].map((match) => match[1]))
  for (const id of ids) {
    const quoted = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    svg = svg
      .replace(new RegExp(`(\\sid\\s*=\\s*["'])${quoted}(["'])`, 'g'), `$1${prefix}-${id}$2`)
      .replace(new RegExp(`url\\(\\s*['"]?#${quoted}['"]?\\s*\\)`, 'g'), `url(#${prefix}-${id})`)
      .replace(new RegExp(`((?:xlink:)?href\\s*=\\s*["'])#${quoted}(["'])`, 'g'), `$1#${prefix}-${id}$2`)
  }
  return svg
}

const inlineScript = (text: string) => text.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')
  .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

/** Reads taste.json, inlines marks and own page HTML and writes the guide's index.html. */
export async function buildGuide(where: Where) {
  const problems: string[] = []
  const warnings: string[] = []
  const file = join(where.folder, GUIDE_FILE)
  let raw: unknown
  try { raw = JSON.parse((await readSafe(file, 4 * 1024 * 1024)).toString()) }
  catch (error) {
    if (isMissing(error)) throw new HttpError(404, `${GUIDE_FILE} fehlt – keine Taste der Version 2.`)
    throw new HttpError(422, `${GUIDE_FILE} ist kein gültiges JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  const parsed = parseTasteGuide(raw)
  problems.push(...parsed.problems)
  warnings.push(...parsed.warnings)
  const { guide } = parsed

  const svg: Record<string, string> = {}
  const marks: [string, string | undefined][] = [
    ['wordmark', guide.marks.wordmark], ['monogram', guide.marks.monogram], ['symbol', guide.marks.symbol],
    ['lockup-horizontal', guide.marks.lockups.horizontal], ['lockup-stacked', guide.marks.lockups.stacked], ['lockup-seal', guide.marks.lockups.seal],
    ...guide.dna.elements.map((element, i): [string, string | undefined] => [`element-${i + 1}`, element.svg]),
  ]
  for (const [kind, path] of marks) {
    if (!path || svg[path]) continue
    if (!/\.svg$/i.test(path)) { problems.push(`${kind}: „${path}“ ist kein SVG.`); continue }
    const local = await localPath(where, path)
    const text = local && await readSafe(local, 2 * 1024 * 1024).then((data) => data.toString(), (error: unknown) => {
      problems.push(`${kind}: „${path}“ ${isMissing(error) ? 'fehlt' : `nicht lesbar (${error instanceof Error ? error.message : error})`}.`)
    })
    if (!text) continue
    const clean = cleanSvg(text, `${kind}-${Object.keys(svg).length + 1}`)
    if (!clean) { problems.push(`${kind}: „${path}“ enthält kein <svg>.`); continue }
    if (!/viewBox/i.test(clean)) warnings.push(`${kind}: kein viewBox – skaliert nicht sauber.`)
    if (!/currentColor/i.test(clean) && /(fill|stroke)\s*[:=]\s*["']?#/i.test(clean)) {
      warnings.push(`${kind}: feste Farben statt currentColor – die Farbversionen (Seite 07) färben es nicht um.`)
    }
    if (/<text\b/i.test(clean)) warnings.push(`${kind}: enthält <text> – auf den Seiten in Geist gesetzt, als Bild-Logo (Marken-Kit) fällt die Schrift auf eine Ersatzschrift zurück. Besser in Pfade umwandeln.`)
    svg[path] = clean
  }

  const html: Record<string, string> = {}
  for (const [id, entry] of Object.entries(guide.pages)) {
    if (!entry.html) continue
    const local = await localPath(where, entry.html)
    if (!local) { problems.push(`pages.${id}.html: „${entry.html}“ liegt nicht im Taste-Ordner.`); continue }
    const text = await readSafe(local, 512 * 1024).then((data) => data.toString(), (error: unknown) => {
      problems.push(`pages.${id}.html: „${entry.html}“ ${isMissing(error) ? 'fehlt' : 'nicht lesbar'}.`)
    })
    // A fragment for the page's stage: no scripts or event handlers (the guide's data stays on the page).
    if (text) html[id] = text.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '').replace(/<script\b[^>]*>/gi, '')
      .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/((?:xlink:)?href\s*=\s*["'])\s*javascript:[^"']*/gi, '$1#')
  }

  const urls: Record<string, string> = {}
  const images = [
    ...guide.references.map((ref, i) => [`references.${i}`, ref.src] as const),
    ...guide.imagery.pins.map((pin, i) => [`imagery.pins.${i}`, pin.src] as const),
    ...guide.imagery.generated.map((image, i) => [`imagery.generated.${i}`, image.src] as const),
    ['mood.image', guide.mood.image] as const,
  ]
  for (const [where_, src] of images) {
    if (!src || urls[src]) continue
    const url = servedUrl(where, src)
    if (!url) { problems.push(`${where_}: „${src}“ liegt in einem Unterordner – Bilder flach in den Taste-Ordner legen oder eine /assets-URL nutzen.`); continue }
    const local = await localPath(where, src)
    const exists = local && await lstat(local).then((info) => info.isFile(), () => false)
    if (!exists) problems.push(`${where_}: Bild „${src}“ fehlt.`)
    urls[src] = url
  }

  const pages = guidePages(guide.purpose)
  const vendor = join(where.root, 'vendor/taste-guidelines')
  const [template, css, js] = await Promise.all(['index.html', 'guide.css', 'guide.js'].map((name) => readFile(join(vendor, name), 'utf8')))
  const data = { guide, svg, html, urls, board: where.board, slug: where.slug, attribution: GUIDE_ATTRIBUTION,
    pages: pages.map(({ id, key, title, chapter, free }) => ({ id, key, title, chapter, ...(free ? { free } : {}) })) }
  const title = guide.title.replace(/[<>&]/g, '').replace(/--/g, '–')
  const index = template
    .replace('<title>Brand Guidelines</title>', () => `<title>Guidelines · ${title}</title>`)
    .replace('Slate Taste 2 · TITLE', () => `Slate Taste 2 · ${title}`)
    .replace('/*GUIDE_CSS*/', () => css.replace(/<\/style/gi, '<\\/style'))
    .replace('/*GUIDE_DATA*/', () => 'window.TASTE_GUIDE = ' + inlineScript(JSON.stringify(data)) + ';')
    .replace('/*GUIDE_JS*/', () => inlineScript(js))
  await writeAtomic(join(where.folder, 'index.html'), index)
  return { guide, problems, warnings, pages, svg: Object.keys(svg), html: Object.keys(html) }
}

/** Renders every page headless: overflowing texts, broken images, missing fonts; screenshots for agents. */
async function renderPages(where: Where, origin: string, ids: string[]) {
  const problems: string[] = []
  const warnings: string[] = []
  const shots: Record<string, string> = {}
  const loose = new Set<string>()
  const dir = join(where.root, '.screenshots', 'taste', `${where.board}-${where.slug}`)
  await rm(dir, { recursive: true, force: true })
  await mkdir(dir, { recursive: true })
  const browser = await chromium.launch({ executablePath: process.env.SLATE_CHROMIUM || undefined }).catch(() => undefined)
  if (!browser) return { problems, warnings: ['Seiten nicht gerendert: kein Chromium (npx playwright-core install chromium-headless-shell).'], shots, dir }
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
    for (const id of ids) {
      try {
        await page.goto(`${origin}${tasteUrl(where.board, where.slug)}?page=${encodeURIComponent(id)}`, { waitUntil: 'load', timeout: 15_000 })
        await page.waitForSelector('html[data-ready]', { timeout: 15_000 })
        const found = await page.evaluate(() => {
          const where = (el: Element) => (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 50)
          return {
            overflow: [...document.querySelectorAll('[data-overflow]')].map(where),
            images: [...document.images].filter((img) => img.complete && !img.naturalWidth).map((img) => img.getAttribute('src') || ''),
            fonts: [...document.fonts].filter((font) => font.status === 'error').map((font) => font.family),
            // Marks whose drawing fills much less than their viewBox sit oddly in lockups and cells.
            loose: [...new Map([...document.querySelectorAll<SVGSVGElement>('[data-mark] > svg')]
              .map((svg) => [svg.parentElement!.dataset.mark!, svg])).entries()].flatMap(([kind, svg]) => {
              const view = svg.viewBox.baseVal
              const box = svg.getBBox()
              if (!view?.width || !view.height || !box.width) return []
              const w = box.width / view.width, h = box.height / view.height
              return w < 0.9 || h < 0.8 ? [`${kind} (Zeichnung ${Math.round(box.x)} ${Math.round(box.y)} ${Math.round(box.width)} ${Math.round(box.height)} im viewBox ${view.x} ${view.y} ${view.width} ${view.height})`] : []
            }),
          }
        })
        for (const text of found.overflow) warnings.push(`Seite ${id}: Text passt nicht („${text}…“) – kürzen.`)
        for (const src of found.images) problems.push(`Seite ${id}: Bild lädt nicht (${src}).`)
        if (found.fonts.length) warnings.push(`Seite ${id}: Schrift nicht geladen (${found.fonts.join(', ')}).`)
        for (const mark of found.loose) if (!loose.has(mark.split(' ')[0])) { loose.add(mark.split(' ')[0]); warnings.push(`viewBox nicht eng: ${mark} – viewBox auf die Zeichnung zuschneiden.`) }
        const file = join(dir, `${id}.png`)
        await page.screenshot({ path: file })
        shots[id] = file
      } catch (error) {
        problems.push(`Seite ${id}: nicht gerendert (${error instanceof Error ? error.message.split('\n')[0] : String(error)}).`)
      }
    }
  } finally { await browser.close() }
  return { problems, warnings, shots, dir }
}

/** `taste check` for a version-2 guide. `notes`: text of the „Marke · Inhalt“ notepad, if the board has one. */
export async function checkGuide(where: Where, origin: string, { notes, render = true }: { notes?: string; render?: boolean } = {}) {
  const built = await buildGuide(where)
  const checked = checkTasteGuide(built.guide, notes)
  const problems = [...built.problems, ...checked.problems]
  const warnings = [...built.warnings, ...checked.warnings]
  const open = placeholderCount(built.guide)
  if (open) warnings.push(`${open} Platzhalter ({{…}}) noch offen.`)
  const rendered = render ? await renderPages(where, origin, built.pages.map((page) => page.id)) : undefined
  if (rendered) { problems.push(...rendered.problems); warnings.push(...rendered.warnings) }
  // ok: nothing broken. complete: also no page waits for content (drafts are ok but not complete).
  const complete = !problems.length && !warnings.some((warning) => /^Seite \w+ .+: /.test(warning) && !/Text passt nicht|Schrift nicht geladen/.test(warning)) && !open
  return {
    ok: !problems.length, complete, version: GUIDE_VERSION, problems, warnings, pages: built.pages.map((page) => `${page.id} ${page.title}`),
    ...(rendered ? { shots: rendered.dir, files: rendered.shots } : {}),
  }
}

const purposes = (value: unknown): GuidePurpose[] => {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\s,]+/) : []
  const cleaned = [...new Set(list.map((item) => String(item).trim().toLowerCase()).filter((item): item is GuidePurpose => item === 'dna' || item === 'marke' || item === 'website'))]
  if (!cleaned.length || (cleaned.length === 1 && cleaned[0] === 'dna')) return ['dna']
  return [...new Set(['marke', ...cleaned.filter((item) => item !== 'dna')])] as GuidePurpose[]
}

/** `taste new` (version 2): compact 1-page DNA card by default (`dna`), or full Brand Guidelines (`marke[,website]`). */
export async function newGuide(where: Omit<Where, 'folder'> & { dir: string }, args: Record<string, unknown>) {
  const folder = join(where.dir, where.slug)
  const purpose = purposes(args.purpose ?? args.zweck)
  const compact = isCompactTaste(purpose)
  const notes = typeof args.notes === 'string' ? args.notes : ''
  const references = (Array.isArray(args.references) ? args.references : []).slice(0, 24).flatMap((value, i) => {
    const entry = typeof value === 'string' ? { src: value } : value && typeof value === 'object' ? value as Record<string, unknown> : {}
    const src = typeof entry.src === 'string' && isGuideFile(entry.src) ? entry.src : ''
    const url = typeof entry.url === 'string' && /^https?:\/\//.test(entry.url) ? entry.url.slice(0, 2000) : ''
    const note = typeof entry.note === 'string' ? entry.note.slice(0, 300) : ''
    return src || url ? [{ id: `ref-${i + 1}`, src, ...(url ? { url } : {}), ...(note ? { note } : {}) }] : []
  })
  const title = String(args.title || where.slug).replace(/[\r\n]/g, ' ').slice(0, 120)
  const motif = String(args.motif ?? args.motiv ?? '').slice(0, 300)
  const guide = compact ? {
    _hilfe: 'Kompakte Taste-Karte (1600×900). Für vollständige Brand Guidelines purpose auf ["marke"] oder ["marke", "website"] setzen.',
    version: 2,
    title,
    purpose,
    ...(motif ? { motif } : {}),
    year: new Date().getFullYear(),
    references,
    dna: {
      attitude: { traits: [], text: '' },
      colors: [],
      type: [],
      imagery: { rules: [], light: '', grade: '', motion: '', crop: '', grain: '' },
      mark: { construction: '', rules: [] },
      composition: [],
      rules: [],
      avoid: '',
      prompt: '',
    },
  } : {
    _hilfe: 'Felder und Seiten: docs/taste-guidelines.md und vendor/taste-guidelines/example/taste.json. {{…}} markiert Platzhalter.',
    version: 2,
    title,
    purpose,
    motif,
    year: new Date().getFullYear(),
    whole: args.whole === true,
    references,
    dna: {
      attitude: { traits: [], text: '' },
      imagery: { rules: [], light: '', grade: '', motion: '', crop: '', grain: '' },
      mark: { construction: '', rules: [] },
      type: [], colors: [], composition: [], elements: [], rules: [], avoid: '', prompt: '', evidence: {},
    },
    transfer: [],
    content: contentFromNotes(notes),
    marks: { lockups: {} },
    imagery: { pins: [], generated: [] },
    mood: { layout: 'center', captions: {}, dim: 0.25 },
    ...(purpose.includes('website') ? { primitives: { unit: 8, radius: { control: 0, card: 0, pill: 999 }, stroke: [1, 1.5], grid: { columns: 12, gutter: 24, margin: 80 }, motion: { ease: 'cubic-bezier(.2,.8,.2,1)', ms: 200 } } } : {}),
    pages: {},
  }
  const temp = join(where.dir, `.neu-${randomUUID()}`)
  await mkdir(temp)
  try {
    await mkdir(join(temp, 'marks'))
    await mkdir(join(temp, 'pages'))
    await writeFile(join(temp, GUIDE_FILE), JSON.stringify(guide, null, 2) + '\n')
    await rename(temp, folder).catch((error: NodeJS.ErrnoException) => {
      if (['ENOTEMPTY', 'EEXIST'].includes(error.code ?? '')) throw new HttpError(409, 'Diese Taste existiert schon.')
      throw error
    })
  } finally { await rm(temp, { recursive: true, force: true }) }
  const full = { ...where, folder }
  const built = await buildGuide(full)
  return {
    slug: where.slug, version: GUIDE_VERSION, compact, folder, json: join(folder, GUIDE_FILE), marks: join(folder, 'marks'), pages: join(folder, 'pages'),
    index: join(folder, 'index.html'), url: tasteUrl(where.board, where.slug), example: join(where.root, 'vendor/taste-guidelines/example/taste.json'),
    pageList: built.pages.map((page) => `${page.id} ${page.title}`), ...(!compact && 'content' in guide ? { content: guide.content } : {}),
  }
}

/** Version and title of a taste folder (v1: canvas index.html, v2: taste.json). */
export async function guideInfo(folder: string) {
  // A folder with taste.json is a guide (version 2), even while the file is broken; the others are canvases.
  const data = await readSafe(join(folder, GUIDE_FILE), 4 * 1024 * 1024).catch((error: unknown) => {
    if (isMissing(error)) return undefined
    throw error
  })
  if (!data) return { version: 1 as const }
  let json: unknown
  try { json = JSON.parse(data.toString()) } catch (error) {
    return { version: 2 as const, invalid: `${GUIDE_FILE} ist kein gültiges JSON: ${error instanceof Error ? error.message : String(error)}` }
  }
  const { guide, problems } = parseTasteGuide(json)
  return { version: 2 as const, title: guide.title, purpose: guide.purpose, pages: guidePages(guide.purpose).length,
    ...(problems.length ? { problems: problems.length } : {}) }
}

export async function readGuide(where: Where) {
  const raw = JSON.parse((await readSafe(join(where.folder, GUIDE_FILE), 4 * 1024 * 1024)).toString())
  const { guide, problems, warnings } = parseTasteGuide(raw)
  const files = await readdir(where.folder, { recursive: true }).catch(() => [] as string[])
  return {
    version: GUIDE_VERSION, slug: where.slug, title: guide.title, guide, problems, warnings,
    pages: guidePages(guide.purpose).map(({ id, key, title, chapter }) => ({ id, key, title, chapter })),
    folder: where.folder, json: join(where.folder, GUIDE_FILE), url: tasteUrl(where.board, where.slug),
    files: files.filter((name) => !name.startsWith('.')).sort(),
  }
}

/** FNV-1a, base 36 – short stable ids for long slugs. */
export function shortHash(text: string) {
  let hash = 0x811c9dc5
  for (const char of text) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0
  return hash.toString(36)
}

const MARK_NAMES = { wordmark: 'Wortmarke', monogram: 'Monogramm', symbol: 'Bildzeichen', horizontal: 'Lockup quer', stacked: 'Lockup gestapelt', seal: 'Siegel' } as const

/**
 * `taste kit`: the guide's marks as flat board assets (`/assets/<board>/taste-<slug>-<kind>.svg`), so
 * the brand kit can list them as logos. Size: the viewBox, longer side 1024.
 */
export async function exportMarks(where: Where) {
  const { guide } = parseTasteGuide(JSON.parse((await readSafe(join(where.folder, GUIDE_FILE), 4 * 1024 * 1024)).toString()))
  const marks = { wordmark: guide.marks.wordmark, monogram: guide.marks.monogram, symbol: guide.marks.symbol, ...guide.marks.lockups }
  const out: { kind: string; name: string; src: string; w: number; h: number }[] = []
  for (const [kind, path] of Object.entries(marks)) {
    const local = path && /\.svg$/i.test(path) ? await localPath(where, path) : undefined
    if (!local) continue
    const text = (await readSafe(local, 2 * 1024 * 1024).catch(() => undefined))?.toString()
    if (!text || !/<svg[\s>]/i.test(text)) continue
    const view = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(text)
    const [vw, vh] = view ? [Number(view[1]), Number(view[2])] : [1, 1]
    const scale = 1024 / Math.max(vw, vh, 1)
    const stem = where.slug.length > 80 ? `${where.slug.slice(0, 70)}-${shortHash(where.slug)}` : where.slug
    const file = `taste-${stem}-${kind}.svg`
    await writeAtomic(join(where.assets, where.board, file), text)
    out.push({ kind, name: `${MARK_NAMES[kind as keyof typeof MARK_NAMES] ?? kind} · ${guide.title}`, src: `/assets/${where.board}/${file}`,
      w: Math.max(1, Math.round(vw * scale)), h: Math.max(1, Math.round(vh * scale)) })
  }
  return { title: guide.title, marks: out }
}
