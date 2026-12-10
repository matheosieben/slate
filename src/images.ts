import { AssetRecordType, createShapeId, type Editor, type TLParentId } from 'tldraw'
import type { PipelineImage } from '../shared/pipeline'

const isSvgUrl = (src: string) => /\.svg($|\?)/i.test(src)

async function svgDimensions(src: string): Promise<{ w: number; h: number } | undefined> {
  try {
    const res = await fetch(src)
    if (!res.ok) return
    const head = (await res.text()).slice(0, 4096)
    const open = head.match(/<svg\b[^>]*>/i)?.[0]
    if (!open) return
    const attr = (name: string) => Number(open.match(new RegExp(`\\s${name}\\s*=\\s*["']([\\d.]+)(?:px)?["']`, 'i'))?.[1])
    const box = open.match(/viewBox\s*=\s*["'][\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)["']/i)
    const w = attr('width') || Number(box?.[1])
    const h = attr('height') || Number(box?.[2])
    if (w > 0 && h > 0) return { w: Math.round(w), h: Math.round(h) }
  } catch {
    /* Fall back to browser image decoding below. */
  }
}

export async function imageSize(src: string): Promise<{ w: number; h: number }> {
  if (isSvgUrl(src)) {
    const parsed = await svgDimensions(src)
    if (parsed) return parsed
  }
  const img = new Image()
  img.src = src
  await img.decode().catch(() => { throw new Error(`Bild konnte nicht geladen werden: ${src}`) })
  return { w: img.naturalWidth || 512, h: img.naturalHeight || 512 }
}

export function placeImage(
  editor: Editor,
  image: PipelineImage,
  position: { x: number; y: number; parentId?: TLParentId },
  w: number,
  options: { name?: string; mimeType?: string | null } = {},
) {
  const assetId = AssetRecordType.createId()
  const id = createShapeId()
  const mimeType = options.mimeType ?? (isSvgUrl(image.src) ? 'image/svg+xml' : null)
  editor.createAssets([AssetRecordType.create({ id: assetId, type: 'image', props: {
    name: options.name ?? image.src.split('/').pop() ?? 'image',
    src: image.src,
    w: image.w,
    h: image.h,
    mimeType,
    isAnimated: false,
  } })])
  editor.createShape({ id, type: 'image', ...position, props: { assetId, w, h: Math.round(image.h * w / image.w) } })
  return id
}
