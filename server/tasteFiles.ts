import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, lstat, mkdir, mkdtemp, open, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { promisify } from 'node:util'
import { chromium } from 'playwright-core'
import { isBoardName } from '../shared/slate.ts'
import { isTasteSlug, tasteUrl } from '../shared/taste.ts'
import { assetDirectory, assetParts } from './assetPaths.ts'
import { buildGuide, checkGuide, exportMarks, guideInfo, newGuide, readGuide } from './tasteGuide.ts'
import { guardSlateRequest, HttpError, isMissing, isObject, methodNotAllowed, readBytes, sendJson } from './http.ts'

const exec = promisify(execFile)
const imageExt = /^\.(?:png|jpe?g|gif|webp|svg|avif|apng|bmp|tiff?|heic)$/i
const invalid = (message: string): never => { throw new HttpError(400, message) }

async function readAsset(file: string) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW)
  try { return await handle.readFile() } finally { await handle.close() }
}

async function newCanvas(root: string, dir: string, slug: string, args: Record<string, unknown>) {
  const title = String(args.title || slug).replace(/[\r\n]/g, ' ')
  const source = String(args.source || '').replace(/[\r\n]/g, ' ')
  if ([title, source].some(value => value.includes('-->') || value.includes('--!>'))) invalid('Ungültiger HTML-Kommentar.')
  const temp = await mkdtemp(join(dir, '.neu-'))
  try {
    const vendor = join(root, 'vendor/extract-taste/canvas')
    const html = (await readFile(join(vendor, 'index.html'), 'utf8'))
      .replace('<title>Taste · SOURCE</title>', () => '<title>Taste · ' + title.replaceAll('&', '&amp;').replaceAll('<', '&lt;') + '</title>')
      .replace('TASTE · SOURCE', () => 'TASTE · ' + title)
      .replace(/Source: +URL, file name or description · captured DATE/, () => 'Source:   ' + source)
    await writeFile(join(temp, 'index.html'), html)
    await copyFile(join(vendor, 'canvas.js'), join(temp, 'canvas.js'))
    let sourceFile: string | undefined
    if (args.image !== undefined) {
      if (!isObject(args.image) || typeof args.image.data !== 'string' || typeof args.image.ext !== 'string' ||
          !imageExt.test(args.image.ext)) throw new HttpError(400, 'Ungültige Bildquelle.')
      sourceFile = 'source' + args.image.ext.toLowerCase()
      await writeFile(join(temp, sourceFile), Buffer.from(args.image.data, 'base64'))
      await writeFile(join(temp, '.gitignore'), 'source.*\n')
    }
    const folder = join(dir, slug)
    await rename(temp, folder).catch((err: NodeJS.ErrnoException) => {
      if (['ENOTEMPTY', 'EEXIST'].includes(err.code ?? '')) throw new HttpError(409, 'Diese Taste-Leinwand existiert schon.')
      throw err
    })
    return { slug, folder, index: join(folder, 'index.html'), canvas: join(folder, 'canvas.js'), source: sourceFile && join(folder, sourceFile) }
  } finally { await rm(temp, { recursive: true, force: true }) }
}

async function heights(url: string, pieces: { id: string; w: number }[]) {
  const result: Record<string, number> = Object.create(null)
  const browser = await chromium.launch({ executablePath: process.env.SLATE_CHROMIUM || undefined }).catch(() => undefined)
  if (!browser) return result
  try {
    const page = await browser.newPage()
    for (const { id, w } of pieces) {
      try {
        await page.setViewportSize({ width: Math.ceil(w), height: 480 })
        await page.goto(url + '?solo=' + encodeURIComponent(id), { timeout: 8000, waitUntil: 'load' })
        // Fonts inside the piece's shadow root only start loading after the first layout, so a
        // single `fonts.ready` can resolve with fallback metrics: measure until the height holds.
        const h = await page.locator('.tc-frame').evaluate(async el => {
          const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
          let last = -1
          for (let i = 0; i < 12; i++) {
            await document.fonts.ready
            await frame()
            const next = Math.ceil(el.getBoundingClientRect().height)
            if (next === last && document.fonts.status === 'loaded') return next
            last = next
            await new Promise(resolve => setTimeout(resolve, 120))
          }
          return last
        }, undefined, { timeout: 5000 })
        if (h > 0) result[id] = h
      } catch { /* The canvas falls back to 480 for this piece. */ }
    }
  } finally { await browser.close() }
  return result
}

async function checkCanvas(root: string, folder: string, url: string) {
  const temp = await mkdtemp(join(tmpdir(), 'slate-taste-check-'))
  try {
    const input = join(temp, 'input')
    const output = join(temp, 'shots')
    await mkdir(input)
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (entry.isFile() && entry.name !== 'index.html') await copyFile(join(folder, entry.name), join(input, entry.name))
    }
    // Vendor checks a file URL. A base URL gives its fonts, tokens and images the same URLs as the board.
    const html = (await readAsset(join(folder, 'index.html'))).toString()
    await writeFile(join(input, 'index.html'), html.replace(/<head\b[^>]*>/i, match => match + '<base href="' + url + '">'))
    const runner = join(root, 'bin/taste-measure.mjs')
    const run = await exec(process.execPath, [runner, 'check', join(input, 'index.html'), output], {
      timeout: 180_000,
      env: { ...process.env, TMPDIR: temp, SLATE_TASTE_CHECK_DIR: temp },
    }).catch((error: NodeJS.ErrnoException & { stdout?: string; stderr?: string }) => {
      if (error.stdout?.includes('\nFix:\n')) return { stdout: error.stdout }
      throw new HttpError(422, error.stderr?.trim() || 'Taste-Check fehlgeschlagen.')
    })
    const section = (heading: string) => (run.stdout.split('\n' + heading + ':\n')[1] || '')
      .split('\n\n')[0].split('\n').filter(line => line.startsWith('- ')).map(line => line.slice(2))
    const problems = section('Fix')
    return { ok: !problems.length, problems, warnings: section('Look at') }
  } finally { await rm(temp, { recursive: true, force: true }) }
}

export function designFiles(root: string, assets: string, origin: string) {
  return async (request: IncomingMessage, response: ServerResponse, board: string) => {
    guardSlateRequest(request, 'x-slate-design', 'Nur aus Slate verfügbar.')
    if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
    if (!isBoardName(board)) invalid('Ungültiger Boardname.')
    const args: unknown = JSON.parse((await readBytes(request, 48 * 1024 * 1024)).toString())
    if (!isObject(args)) throw new HttpError(400, 'Ungültige Anfrage.')
    if (args.action === 'html-new' || args.action === 'html-write') {
      if (typeof args.html !== 'string') throw new HttpError(400, 'HTML fehlt.')
      if (args.action === 'html-new') {
        const dir = await assetDirectory(assets, board, undefined, true)
        const stem = String(args.title || 'html').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
          .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100) || 'html'
        for (let n = 1; ; n++) {
          const file = stem + (n === 1 ? '' : '-' + n) + '.html'
          try { await writeFile(join(dir, file), args.html, { flag: 'wx' }) }
          catch (err) { if ((err as NodeJS.ErrnoException).code === 'EEXIST') continue; throw err }
          return sendJson(response, 201, { src: '/assets/' + board + '/' + file })
        }
      }
      const src = String(args.src).split(/[?#]/)[0]
      if (!src.startsWith('/assets/' + board + '/')) invalid('Die HTML-Datei muss zu diesem Board gehören.')
      const { slug, file } = assetParts(src.slice('/assets/'.length))
      if (!/^\.(html?|svg)$/i.test(extname(file))) invalid('Eine HTML- oder SVG-Datei auswählen.')
      const dir = await assetDirectory(assets, board, slug)
      const path = join(dir, file)
      if (!(await lstat(path)).isFile()) invalid('Ungültige HTML-Datei.')
      const temp = join(dir, '.' + randomUUID())
      try {
        await writeFile(temp, args.html, { flag: 'wx' })
        await rename(temp, path)
      } finally { await rm(temp, { force: true }) }
      return sendJson(response, 200, { src })
    }
    if (args.action === 'list' || args.action === 'new') {
      const parent = await assetDirectory(assets, board, undefined, args.action === 'new').catch(error => {
        if (args.action === 'list' && error instanceof HttpError && error.status === 404) return null
        throw error
      })
      if (!parent) return sendJson(response, 200, [])
      const dir = join(parent, 'taste')
      if (args.action === 'new') await mkdir(dir, { recursive: true })
      const info = await lstat(dir).catch(error => { if (!isMissing(error)) throw error })
      if (!info) return sendJson(response, 200, [])
      if (!info.isDirectory()) invalid('Ungültiger Taste-Ordner.')
      if (args.action === 'list') {
        const slugs = (await readdir(dir, { withFileTypes: true })).filter(entry => entry.isDirectory() && isTasteSlug(entry.name)).map(entry => entry.name).sort()
        return sendJson(response, 200, await Promise.all(slugs.map(async slug => ({ slug, ...(await guideInfo(join(dir, slug))
          .catch((error: unknown) => ({ version: 2 as const, invalid: error instanceof Error ? error.message : String(error) }))) }))))
      }
      if (!isTasteSlug(args.slug)) throw new HttpError(400, 'Ungültiger Taste-Slug.')
      // Version 1 (free taste canvas from vendor/extract-taste) only on request; new tastes are guides.
      if (args.format === 'canvas') return sendJson(response, 201, await newCanvas(root, dir, args.slug, args))
      return sendJson(response, 201, await newGuide({ root, assets, board, slug: args.slug, dir }, args))
    }
    if (!isTasteSlug(args.slug)) throw new HttpError(400, 'Ungültiger Taste-Slug.')
    const folder = await assetDirectory(assets, board, args.slug)
    const url = origin + tasteUrl(board, args.slug)
    const info = await guideInfo(folder)
    if (args.action === 'info') return sendJson(response, 200, { slug: args.slug, ...info })
    if (info.version === 2) {
      const where = { root, assets, board, slug: args.slug, folder }
      if (args.action === 'read') return sendJson(response, 200, await readGuide(where))
      if (args.action === 'build') {
        const built = await buildGuide(where)
        return sendJson(response, 200, { title: built.guide.title, pages: built.pages, problems: built.problems, warnings: built.warnings })
      }
      if (args.action === 'check') {
        return sendJson(response, 200, await checkGuide(where, origin, { notes: typeof args.notes === 'string' ? args.notes : undefined, render: args.render !== false }))
      }
      if (args.action === 'marks') return sendJson(response, 200, await exportMarks(where))
      invalid('Unbekannte Aktion für eine Taste der Version 2.')
    }
    if (args.action === 'check') return sendJson(response, 200, await checkCanvas(root, folder, url))
    if (args.action === 'heights' && Array.isArray(args.pieces)) {
      const pieces = args.pieces.flatMap((p: unknown) =>
        isObject(p) && typeof p.id === 'string' && typeof p.w === 'number' && p.w > 0 ? [{ id: p.id, w: p.w }] : [])
      return sendJson(response, 200, await heights(url, pieces))
    }
    invalid('Unbekannte Aktion.')
  }
}
