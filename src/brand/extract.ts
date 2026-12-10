import { atom, type Editor, type TLShape } from 'tldraw'
import { brandId, imagePaletteName, uniqueName } from '../../shared/brand'
import { boardKitName, updateBrandKit } from './store'
import { hexToRgb } from '../ui/ColorPicker'

export type PaletteReveal = { kit: string; id: string }

const paletteRequests = new WeakMap<Editor, ReturnType<typeof createPaletteRequest>>()

function createPaletteRequest() {
  return atom<PaletteReveal | null>('slate palette reveal', null)
}

export function paletteRequest(editor: Editor) {
  const request = paletteRequests.get(editor) ?? createPaletteRequest()
  paletteRequests.set(editor, request)
  return request
}

export async function extractImagePalette(editor: Editor, shape: TLShape) {
  const asset = shape.type === 'image' && shape.props.assetId ? editor.getAsset(shape.props.assetId) : undefined
  if (asset?.type !== 'image' || !asset.props.src) throw new Error('Das Bild hat keine Quelle.')
  const kit = boardKitName(editor)
  const colors = await extractPalette(asset.props.src)
  if (!colors.length) throw new Error('Das Bild enthält keine sichtbaren Farben.')
  let id = ''
  let name = ''
  const saved = await updateBrandKit(kit, (current) => {
    name = uniqueName(imagePaletteName(asset.props.name ?? ''), current.palettes.map((palette) => palette.name))
    id = brandId(name, current.palettes.map((palette) => palette.id))
    const source = /^\/assets\//.test(asset.props.src ?? '') ? { source: asset.props.src! } : {}
    return { ...current, palettes: [...current.palettes, { id, name, colors: colors.map((hex) => ({ hex, name: '' })), ...source }] }
  })
  const palette = saved.palettes.find((entry) => entry.id === id)
  if (!palette) throw new Error('Die gespeicherte Palette fehlt.')
  if (!editor.isDisposed && boardKitName(editor) === kit) paletteRequest(editor).set({ kit, id })
  return palette
}

const toHex = (rgb: number[]) => '#' + rgb.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('').toUpperCase()
const distance = (a: number[], b: number[]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2

/** Dominant colours of an image (k-means on a 72 px thumbnail), most common first. */
export async function extractPalette(src: string, count = 6) {
  const image = new Image()
  image.src = src
  await image.decode()
  const scale = 72 / Math.max(image.naturalWidth, image.naturalHeight, 1)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Farben konnten nicht gelesen werden.')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data
  const pixels: number[][] = []
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 160) pixels.push([data[i], data[i + 1], data[i + 2]])
  if (!pixels.length) return []

  // Deterministic seeds: pixels spread over the luminance range.
  const sorted = [...pixels].sort((a, b) => (a[0] * 2 + a[1] * 7 + a[2]) - (b[0] * 2 + b[1] * 7 + b[2]))
  const k = Math.min(count + 2, pixels.length)
  let centers = Array.from({ length: k }, (_, i) => [...sorted[Math.floor((i + 0.5) * sorted.length / k)]])
  let sizes: number[] = []
  for (let round = 0; round < 12; round++) {
    const sums = centers.map(() => [0, 0, 0])
    sizes = centers.map(() => 0)
    for (const pixel of pixels) {
      let best = 0
      for (let c = 1; c < centers.length; c++) if (distance(pixel, centers[c]) < distance(pixel, centers[best])) best = c
      sums[best][0] += pixel[0]; sums[best][1] += pixel[1]; sums[best][2] += pixel[2]
      sizes[best]++
    }
    centers = centers.map((center, c) => sizes[c] ? sums[c].map((sum) => sum / sizes[c]) : center)
  }
  const ranked = centers.map((center, c) => ({ center, size: sizes[c] })).filter(({ size }) => size > 0)
    .sort((a, b) => b.size - a.size)
  const picked: number[][] = []
  for (const { center } of ranked) {
    if (picked.every((other) => distance(center, other) > 28 ** 2)) picked.push(center)
    if (picked.length === count) break
  }
  return picked.map(toHex)
}

export const isLight = (hex: string) => {
  const [r, g, b] = hexToRgb(hex)
  return r * 0.299 + g * 0.587 + b * 0.114 > 160
}
