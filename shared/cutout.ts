// Local background removal for images on a flat background (logos, marks, product shots on a
// plain colour). Works on raw RGBA pixels, so the browser (canvas ImageData) and the server
// (decoded PNG) share it. Complex backgrounds need GPT Image instead (see `remove-background`).

type Pixels = Uint8Array | Uint8ClampedArray

export type CutoutOptions = {
  /** 0–100: how far a colour may be from the background colour and still count as background (default 12). */
  tolerance?: number
  /** Also clear enclosed areas of the background colour (letter counters, gaps in rings). Default false. */
  holes?: boolean
}

export type CutoutResult =
  | { ok: true; background: string; removed: number }
  | { ok: false; reason: string }

const MAX_DISTANCE = Math.sqrt(3 * 255 * 255)

const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()

/** Share of pixels that are (nearly) fully transparent. */
export function transparentShare(data: Pixels, w: number, h: number) {
  let clear = 0
  for (let i = 3; i < w * h * 4; i += 4) if (data[i] < 16) clear++
  return clear / (w * h)
}

/**
 * The dominant colour along the image border and how much of the border it covers.
 * Transparent border pixels count as "already cut out".
 */
export function borderColor(data: Pixels, w: number, h: number) {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>()
  let total = 0
  let clear = 0
  const step = Math.max(1, Math.floor((w + h) * 2 / 4000))
  const sample = (x: number, y: number) => {
    const i = (y * w + x) * 4
    total++
    if (data[i + 3] < 16) return void clear++
    const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3)
    const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
    bin.n++
    bin.r += data[i]
    bin.g += data[i + 1]
    bin.b += data[i + 2]
    bins.set(key, bin)
  }
  for (let x = 0; x < w; x += step) { sample(x, 0); sample(x, h - 1) }
  for (let y = 0; y < h; y += step) { sample(0, y); sample(w - 1, y) }
  // Merge neighbouring bins so gradients from JPEG noise still count as one colour.
  let best: { n: number; r: number; g: number; b: number } | undefined
  for (const [key, bin] of bins) {
    const r = key >> 10, g = (key >> 5) & 31, b = key & 31
    let n = 0
    for (const [other, entry] of bins) {
      if (Math.abs((other >> 10) - r) <= 1 && Math.abs(((other >> 5) & 31) - g) <= 1 && Math.abs((other & 31) - b) <= 1) n += entry.n
    }
    if (!best || n > best.n) best = { n, r: bin.r / bin.n, g: bin.g / bin.n, b: bin.b / bin.n }
  }
  return { color: best ? [best.r, best.g, best.b] as const : undefined, share: best ? best.n / total : 0, clear: clear / total }
}

/**
 * Makes the flat background transparent, in place: flood fill from the border through pixels close
 * to the background colour; along the edge, alpha comes from how far each pixel lies between the
 * background and the nearest foreground colour, and the background is un-mixed from its colour
 * (no light halo on dark canvases).
 */
export function removeFlatBackground(data: Pixels, w: number, h: number, options: CutoutOptions = {}): CutoutResult {
  const { color, share, clear } = borderColor(data, w, h)
  if (clear > 0.9) return { ok: false, reason: 'Das Bild ist am Rand schon transparent.' }
  if (!color || share + clear < 0.55) {
    return { ok: false, reason: 'Der Hintergrund ist nicht einfarbig – „Mit KI freistellen“ verwenden.' }
  }
  const [br, bg, bb] = color
  const tolerance = Math.min(100, Math.max(0, options.tolerance ?? 12))
  const hard = (tolerance / 100) * MAX_DISTANCE * 0.5
  /** Edge pixels whose neighbourhood never gets further from the background than this are noise. */
  const faint = hard * 2 + 16
  const n = w * h
  const distance = new Float32Array(n)
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const dr = data[i] - br, dg = data[i + 1] - bg, db = data[i + 2] - bb
    distance[p] = data[i + 3] < 16 ? 0 : Math.sqrt(dr * dr + dg * dg + db * db)
  }

  // Background core: flood fill from the border (and, for holes, from every background pixel).
  const core = new Uint8Array(n)
  const queue = new Int32Array(n)
  let head = 0
  let tail = 0
  const push = (p: number) => {
    if (core[p] || distance[p] > hard) return
    core[p] = 1
    queue[tail++] = p
  }
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x) }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1) }
  if (options.holes) for (let p = 0; p < n; p++) push(p)
  while (head < tail) {
    const p = queue[head++]
    const x = p % w
    if (x > 0) push(p - 1)
    if (x < w - 1) push(p + 1)
    if (p >= w) push(p - w)
    if (p < n - w) push(p + w)
  }

  const nearCore = (x: number, y: number, r: number) => {
    for (let dy = -r; dy <= r; dy++) {
      const yy = y + dy
      if (yy < 0 || yy >= h) continue
      for (let dx = -r; dx <= r; dx++) {
        const xx = x + dx
        if (xx >= 0 && xx < w && core[yy * w + xx]) return true
      }
    }
    return false
  }

  const alpha = new Float32Array(n).fill(1)
  for (let p = 0; p < n; p++) {
    if (core[p]) {
      alpha[p] = 0
      continue
    }
    const x = p % w
    const y = (p - x) / w
    if (!nearCore(x, y, 2)) continue
    // Foreground estimate: the pixel nearby that is furthest from the background colour.
    let best = p
    for (let dy = -3; dy <= 3; dy++) {
      const yy = y + dy
      if (yy < 0 || yy >= h) continue
      for (let dx = -3; dx <= 3; dx++) {
        const xx = x + dx
        const q = yy * w + xx
        if (xx >= 0 && xx < w && !core[q] && distance[q] > distance[best]) best = q
      }
    }
    if (distance[best] < faint) {
      alpha[p] = 0
      continue
    }
    const i = p * 4, f = best * 4
    const fr = data[f] - br, fg = data[f + 1] - bg, fb = data[f + 2] - bb
    const cr = data[i] - br, cg = data[i + 1] - bg, cb = data[i + 2] - bb
    alpha[p] = Math.min(1, Math.max(0, (cr * fr + cg * fg + cb * fb) / (fr * fr + fg * fg + fb * fb)))
  }

  let removed = 0
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const a = alpha[p]
    if (a >= 1) continue
    removed += 1 - a
    if (a > 0) {
      // Un-mix the background colour from the edge pixel.
      data[i] = Math.max(0, Math.min(255, br + (data[i] - br) / a))
      data[i + 1] = Math.max(0, Math.min(255, bg + (data[i + 1] - bg) / a))
      data[i + 2] = Math.max(0, Math.min(255, bb + (data[i + 2] - bb) / a))
    }
    data[i + 3] = Math.round(data[i + 3] * a)
  }
  if (removed / n < 0.01) return { ok: false, reason: 'Kein Hintergrund zum Entfernen gefunden.' }
  return { ok: true, background: hex(br, bg, bb), removed: removed / n }
}
