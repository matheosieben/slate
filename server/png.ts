import { deflateSync, inflateSync } from 'node:zlib'

/**
 * Minimal PNG codec for generated images (8-bit, non-interlaced – what GPT Image writes):
 * decode to RGBA and encode RGBA, so the server can check and fix transparency without a
 * dependency. Other PNG variants throw; callers keep the original file then.
 */

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(buffer: Buffer) {
  let c = 0xffffffff
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export type Rgba = { w: number; h: number; data: Uint8Array }

export function decodePng(file: Buffer): Rgba {
  if (!file.subarray(0, 8).equals(SIGNATURE)) throw new Error('Keine PNG-Datei.')
  let pos = 8
  let w = 0, h = 0, depth = 0, type = -1, interlace = 0
  let palette: Buffer | undefined
  let paletteAlpha: Buffer | undefined
  const idat: Buffer[] = []
  while (pos + 8 <= file.length) {
    const length = file.readUInt32BE(pos)
    const kind = file.toString('ascii', pos + 4, pos + 8)
    const data = file.subarray(pos + 8, pos + 8 + length)
    if (kind === 'IHDR') {
      w = data.readUInt32BE(0)
      h = data.readUInt32BE(4)
      depth = data[8]
      type = data[9]
      interlace = data[12]
    } else if (kind === 'PLTE') palette = data
    else if (kind === 'tRNS') paletteAlpha = data
    else if (kind === 'IDAT') idat.push(data)
    else if (kind === 'IEND') break
    pos += 12 + length
  }
  const channels = CHANNELS[type]
  if (depth !== 8 || interlace !== 0 || !channels || !w || !h) throw new Error('Nicht unterstütztes PNG-Format.')
  const raw = inflateSync(Buffer.concat(idat))
  const stride = w * channels
  if (raw.length < h * (stride + 1)) throw new Error('PNG-Daten sind unvollständig.')
  const pixels = Buffer.alloc(h * stride)
  let previous = Buffer.alloc(stride)
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    const current = pixels.subarray(y * stride, (y + 1) * stride)
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? current[i - channels] : 0
      const b = previous[i]
      const c = i >= channels ? previous[i - channels] : 0
      let value = line[i]
      if (filter === 1) value += a
      else if (filter === 2) value += b
      else if (filter === 3) value += (a + b) >> 1
      else if (filter === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c)
        value += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      current[i] = value & 255
    }
    previous = current
  }
  const data = new Uint8Array(w * h * 4)
  for (let p = 0; p < w * h; p++) {
    const s = p * channels
    const d = p * 4
    if (type === 6) data.set(pixels.subarray(s, s + 4), d)
    else if (type === 2) { data[d] = pixels[s]; data[d + 1] = pixels[s + 1]; data[d + 2] = pixels[s + 2]; data[d + 3] = 255 }
    else if (type === 0) { data[d] = data[d + 1] = data[d + 2] = pixels[s]; data[d + 3] = 255 }
    else if (type === 4) { data[d] = data[d + 1] = data[d + 2] = pixels[s]; data[d + 3] = pixels[s + 1] }
    else {
      const index = pixels[s]
      if (!palette || index * 3 + 2 >= palette.length) throw new Error('PNG-Palette fehlt.')
      data[d] = palette[index * 3]; data[d + 1] = palette[index * 3 + 1]; data[d + 2] = palette[index * 3 + 2]
      data[d + 3] = paletteAlpha && index < paletteAlpha.length ? paletteAlpha[index] : 255
    }
  }
  return { w, h, data }
}

function chunk(kind: string, data: Buffer) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(kind, 4, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0)
  return Buffer.concat([head, data, crc])
}

/** RGBA → PNG (Sub filter on every row, which suits flat artwork well). */
export function encodePng({ w, h, data }: Rgba) {
  const stride = w * 4
  const raw = Buffer.alloc(h * (stride + 1))
  for (let y = 0; y < h; y++) {
    const row = y * (stride + 1)
    raw[row] = 1
    for (let i = 0; i < stride; i++) {
      const value = data[y * stride + i]
      raw[row + 1 + i] = (value - (i >= 4 ? data[y * stride + i - 4] : 0)) & 255
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(w, 0)
  header.writeUInt32BE(h, 4)
  header[8] = 8
  header[9] = 6
  return Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))])
}
