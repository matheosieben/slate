/** Pixel size of PNG, GIF, JPEG and WebP data (undefined when unknown or unsupported). */
export function imageSize(data: Buffer): { w: number; h: number } | undefined {
  try {
    const ascii = (start: number, end: number) => data.toString('latin1', start, end)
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
      // Walk JPEG segments up to the first start-of-frame marker.
      for (let i = 2; i + 9 < data.length;) {
        if (data[i] !== 0xff) return undefined
        const marker = data[i + 1]
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { w: data.readUInt16BE(i + 7), h: data.readUInt16BE(i + 5) }
        }
        i += 2 + data.readUInt16BE(i + 2)
      }
    }
  } catch {
    // Truncated data: fall through.
  }
  return undefined
}
