import { lstat, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { isBoardName } from '../shared/slate.ts'
import { isTasteSlug } from '../shared/taste.ts'
import { HttpError, isMissing } from './http.ts'

export const assetFilename = /^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9]+)?$/

export async function assetDirectory(root: string, board: string, slug?: string, create = false) {
  if (!isBoardName(board) || (slug !== undefined && !isTasteSlug(slug))) throw new HttpError(400, 'Ungültiger Asset-Pfad.')
  let dir = root
  for (const part of slug === undefined ? [board] : [board, 'taste', slug]) {
    dir = join(dir, part)
    if (create) await mkdir(dir).catch((err: NodeJS.ErrnoException) => { if (err.code !== 'EEXIST') throw err })
    const info = await lstat(dir).catch((error: unknown) => { if (isMissing(error)) throw new HttpError(404, 'Ordner fehlt.'); throw error })
    if (!info.isDirectory()) throw new HttpError(400, 'Ungültiger Asset-Ordner.')
  }
  return dir
}

export function assetParts(path: string) {
  const parts = path.split('/')
  const [board] = parts
  const file = parts.at(-1)!
  const slug = parts.length === 4 && parts[1] === 'taste' ? parts[2] : undefined
  if (!isBoardName(board) || !assetFilename.test(file) || (parts.length !== 2 && !isTasteSlug(slug))) {
    throw new HttpError(404, 'Asset fehlt.')
  }
  return { board, slug, file }
}
