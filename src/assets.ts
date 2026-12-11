import type { TLAssetContext, TLAssetStore, TLAsset } from 'tldraw'

export async function uploadBoardAsset(board: string, file: File, signal?: AbortSignal): Promise<{ src: string }> {
  const response = await fetch(`/api/assets/${board}`, {
    method: 'POST',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      'x-filename': encodeURIComponent(file.name),
    },
    body: file,
    signal,
  })
  if (!response.ok) throw new Error(`Upload fehlgeschlagen (${response.status})`)
  return await response.json()
}

/** Must match `THUMB_WIDTHS` in server/thumbs.ts. */
const THUMB_WIDTHS = [128, 256, 512, 1024, 2048]
const RASTER = /^\/assets\/[^?#]+\.(png|jpe?g)$/i

/**
 * URL for an image at the size it is shown: a board full of 2K renders, seen zoomed out, loads
 * and decodes small copies (`?w=`, built by the server) instead of every original. Exports,
 * copy/paste and anything that leaves the canvas get the original.
 */
export function resolveAssetSrc(asset: TLAsset, context: TLAssetContext) {
  const src = asset.props.src
  if (!src || asset.type !== 'image' || context.shouldResolveToOriginal || !RASTER.test(src)) return src
  const native = asset.props.w
  if (!native) return src
  const needed = native * context.steppedScreenScale * (context.dpr || 1)
  const width = THUMB_WIDTHS.find((entry) => entry >= needed)
  // Close to native size: the original is the right file.
  if (!width || width * 1.15 >= native) return src
  return `${src}?w=${width}`
}

/** `original`: always the full file (`?capture=1` screenshots must not catch a small copy). */
/**
 * A downscaled copy for small previews in cards and panels (`px`: largest CSS width it is shown
 * at; the device pixel ratio is added here). Other sources are returned unchanged.
 */
export function thumbSrc(src: string, px: number): string
export function thumbSrc(src: string | undefined, px: number): string | undefined
export function thumbSrc(src: string | undefined, px: number) {
  if (!src || !RASTER.test(src)) return src
  const needed = px * Math.min(2, Math.max(1, globalThis.devicePixelRatio || 1))
  const width = THUMB_WIDTHS.find((entry) => entry >= needed)
  return width ? `${src}?w=${width}` : src
}

export function boardAssets(board: string, original = false): TLAssetStore {
  return {
    upload: (_asset, file, signal) => uploadBoardAsset(board, file, signal),
    resolve: original ? (asset) => asset.props.src : resolveAssetSrc,
  }
}
