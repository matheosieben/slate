import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { mkdir, open, rename, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { imageSize } from './imageSize.ts'

/**
 * Downscaled copies of raster assets for the canvas: tldraw asks for an image at the size it is
 * shown (`?w=512`), so a zoomed-out board decodes a few hundred KB instead of hundreds of MB.
 * Built with macOS `sips`, cached in the temp folder (keyed by path, size, mtime and width), so
 * the originals stay untouched and the cache can be dropped any time.
 */

const exec = promisify(execFile)
const SIPS = '/usr/bin/sips'
/** Widths the client may request (powers of two keep the cache small). */
export const THUMB_WIDTHS = new Set([128, 256, 512, 1024, 2048])
const RASTER = /\.(png|jpe?g)$/i
const cacheDir = join(tmpdir(), 'slate-thumbs')
const MAX_JOBS = 4

let available: Promise<boolean> | undefined
const inflight = new Map<string, Promise<string | null>>()
let running = 0
const queue: (() => void)[] = []

function sipsAvailable() {
  available ??= process.platform !== 'darwin'
    ? Promise.resolve(false)
    : stat(SIPS).then(() => true, () => false)
  return available
}

async function limited<T>(job: () => Promise<T>): Promise<T> {
  if (running >= MAX_JOBS) await new Promise<void>((resolve) => queue.push(resolve))
  running++
  try {
    return await job()
  } finally {
    running--
    queue.shift()?.()
  }
}

/**
 * Native width and alpha from the file head. PNG colour types 4 and 6 carry alpha; indexed PNGs
 * (3) may via tRNS – those stay PNG, everything else becomes a JPEG thumbnail.
 */
async function probe(file: string) {
  const handle = await open(file, constants.O_RDONLY)
  try {
    const head = Buffer.alloc(128 * 1024)
    const { bytesRead } = await handle.read(head, 0, head.length, 0)
    const data = head.subarray(0, bytesRead)
    const png = data.toString('latin1', 1, 4) === 'PNG'
    return { width: imageSize(data)?.w, alpha: png && [3, 4, 6].includes(data[25]) }
  } finally {
    await handle.close()
  }
}

/**
 * Path of a cached copy of `file` at most `width` px wide, or null when the original should be
 * served (not a PNG/JPEG, already small enough, no `sips`, or conversion failed).
 */
export async function thumbnail(file: string, width: number, size: number, mtimeMs: number): Promise<string | null> {
  if (!THUMB_WIDTHS.has(width) || !RASTER.test(file) || !(await sipsAvailable())) return null
  const key = createHash('sha1').update(`${file}\0${size}\0${mtimeMs}\0${width}`).digest('hex')
  const pending = inflight.get(key)
  if (pending) return pending
  const job = (async () => {
    const { width: native, alpha } = await probe(file)
    // Already narrow enough: the original is as cheap as a copy.
    if (!native || native <= width * 1.15) return null
    const out = join(cacheDir, `${key}.${alpha ? 'png' : 'jpg'}`)
    if (await stat(out).then((info) => info.size > 0, () => false)) return out
    return limited(async () => {
      await mkdir(cacheDir, { recursive: true })
      const temp = `${out}.${process.pid}.${Date.now()}.tmp`
      const format = alpha ? ['-s', 'format', 'png'] : ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82']
      await exec(SIPS, [...format, '--resampleWidth', String(width), file, '--out', temp], { timeout: 20_000 })
      await rename(temp, out)
      return out
    })
  })().catch(() => null).finally(() => inflight.delete(key))
  inflight.set(key, job)
  return job
}
