// File helpers shared by the Slate CLI and the Slate MCP server.
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
export const BASE = process.env.SLATE_URL ?? 'http://127.0.0.1:7400'
export const DEFAULT_BOARD = process.env.SLATE_BOARD ?? 'brand'

const exec = promisify(execFile)

export const MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.html': 'text/html',
  '.htm': 'text/html',
}

const ASSET_URL = /^\/assets\/([a-z0-9][a-z0-9_-]{0,63})\/([a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9]+)?)$/

/** Absolute path of a board asset URL (`/assets/<board>/<file>`), undefined for anything else. */
export function assetPath(src) {
  const match = typeof src === 'string' ? ASSET_URL.exec(src) : null
  return match ? join(ROOT, 'assets', match[1], match[2]) : undefined
}

/** Pixel size of PNG, GIF, JPEG, WebP and SVG files (undefined when unknown). */
export function imageDimensions(data) {
  const ascii = (start, end) => data.toString('latin1', start, end)
  if (ascii(1, 4) === 'PNG') return { w: data.readUInt32BE(16), h: data.readUInt32BE(20) }
  if (ascii(0, 3) === 'GIF') return { w: data.readUInt16LE(6), h: data.readUInt16LE(8) }
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') {
    const chunk = ascii(12, 16)
    if (chunk === 'VP8X') return { w: 1 + data.readUIntLE(24, 3), h: 1 + data.readUIntLE(27, 3) }
    if (chunk === 'VP8 ') return { w: data.readUInt16LE(26) & 0x3fff, h: data.readUInt16LE(28) & 0x3fff }
    if (chunk === 'VP8L') {
      const bits = data.readUInt32LE(21)
      return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 }
    }
  }
  if (data[0] === 0xff && data[1] === 0xd8) {
    for (let i = 2; i + 9 < data.length; ) {
      if (data[i] !== 0xff) return
      const marker = data[i + 1]
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { w: data.readUInt16BE(i + 7), h: data.readUInt16BE(i + 5) }
      }
      i += 2 + data.readUInt16BE(i + 2)
    }
  }
  const svg = ascii(0, Math.min(data.length, 4096))
  if (/<svg[\s>]/.test(svg)) {
    const attr = (name) => Number(svg.match(new RegExp(`<svg[^>]*\\s${name}="([\\d.]+)(px)?"`))?.[1])
    const box = svg.match(/viewBox="[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)"/)
    const w = attr('width') || Number(box?.[1])
    const h = attr('height') || Number(box?.[2])
    if (w && h) return { w: Math.round(w), h: Math.round(h) }
  }
}

const RASTER = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])

/**
 * A raster image as base64 for an agent to look at, scaled down to `maxSide` with macOS `sips`
 * (PNG stays PNG so transparency survives). Undefined for SVG or when it cannot be read.
 */
export async function shrinkImage(file, maxSide = 768, { jpeg = false } = {}) {
  const mimeType = MIME[extname(file).toLowerCase()]
  if (!RASTER.has(mimeType)) return undefined
  const data = await readFile(file).catch(() => undefined)
  if (!data) return undefined
  const size = imageDimensions(data)
  if (size && Math.max(size.w, size.h) <= maxSide && data.length < 1_200_000) return { data: data.toString('base64'), mimeType }
  const dir = await mkdtemp(join(tmpdir(), 'slate-preview-'))
  try {
    const png = mimeType === 'image/png' && !jpeg
    const out = join(dir, png ? 'preview.png' : 'preview.jpg')
    await exec('sips', ['-Z', String(maxSide), ...(png ? [] : ['-s', 'format', 'jpeg', '-s', 'formatOptions', '80']), file, '--out', out], { timeout: 20_000 })
    return { data: (await readFile(out)).toString('base64'), mimeType: png ? 'image/png' : 'image/jpeg' }
  } catch {
    return undefined
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
