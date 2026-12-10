import type { EffectGrade, EffectParams } from '../../shared/effects'

/**
 * Local real-time Canvas2D procedural effect engine:
 * - Directional slow-shutter motion blur (panning "im Vorbeifahren")
 * - 8×8 Bayer ordered dither, Floyd-Steinberg error diffusion, matrix stipple, halftone,
 *   edge-aware typographic ASCII (`0 o : .`), and editorial duotone
 * - Full / Edge (Sobel) / Shadow / Highlight masking
 * - Replace (transparent or solid ground) & Offset Overlay compositing (Mustang / Opacity)
 * - Deterministic analog film grain
 */

const BAYER_8 = [
  0, 32, 8, 40, 2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
]

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ]
}

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v)

/** Deterministic fast hash noise in [-1, 1] for authentic film grain without shimmer. */
function hashNoise(x: number, y: number) {
  let n = (x * 374761393 + y * 668265263) ^ 0x5bf03635
  n = (n ^ (n >> 13)) * 1274126177
  return (((n ^ (n >> 16)) >>> 0) / 0xffffffff) * 2 - 1
}

/** Loads an image element from a local Slate asset URL (cached in-memory for instant scrubbing). */
const imageCache = new Map<string, Promise<HTMLImageElement>>()
export function loadEffectSource(src: string): Promise<HTMLImageElement> {
  let pending = imageCache.get(src)
  if (!pending) {
    pending = new Promise((resolve, reject) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => resolve(img)
      img.onerror = () => { imageCache.delete(src); reject(new Error(`Bild konnte nicht geladen werden: ${src}`)) }
      img.src = src
    })
    imageCache.set(src, pending)
  }
  return pending
}

/** Applies directional multi-tap motion blur along `angleDeg` with Gaussian tap weights. */
function applyDirectionalBlur(src: ImageData, radiusPx: number, angleDeg: number): ImageData {
  if (radiusPx < 1) return src
  const { width: w, height: h, data } = src
  const out = new Uint8ClampedArray(data.length)
  const rad = (angleDeg * Math.PI) / 180
  const dx = Math.cos(rad)
  const dy = Math.sin(rad)
  const taps = Math.min(24, Math.max(6, Math.round(radiusPx)))
  const weights: number[] = []
  let wSum = 0
  for (let t = -taps; t <= taps; t++) {
    const norm = t / taps
    const weight = Math.exp(-2.2 * norm * norm)
    weights.push(weight)
    wSum += weight
  }
  const step = radiusPx / taps
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0
      let wi = 0
      for (let t = -taps; t <= taps; t++, wi++) {
        const sx = Math.min(w - 1, Math.max(0, Math.round(x + dx * t * step)))
        const sy = Math.min(h - 1, Math.max(0, Math.round(y + dy * t * step)))
        const idx = (sy * w + sx) * 4
        const weight = weights[wi]
        r += data[idx] * weight
        g += data[idx + 1] * weight
        b += data[idx + 2] * weight
        a += data[idx + 3] * weight
      }
      const o = (y * w + x) * 4
      out[o] = r / wSum
      out[o + 1] = g / wSum
      out[o + 2] = b / wSum
      out[o + 3] = a / wSum
    }
  }
  return new ImageData(out, w, h)
}

/** Computes contrast-adjusted luminance [0..1] and Sobel edge magnitude [0..1] per pixel. */
function analyzeLuminance(img: ImageData, contrast: number, threshold: number, invert: boolean) {
  const { width: w, height: h, data } = img
  const count = w * h
  const luma = new Float32Array(count)
  const factor = (100 + contrast * 1.4) / 100
  const bias = threshold / 200
  for (let i = 0; i < count; i++) {
    const o = i * 4
    const alpha = data[o + 3] / 255
    let y = (0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2]) / 255
    // Treat transparent pixels as light ground so cutouts dither cleanly.
    y = y * alpha + (1 - alpha)
    y = (y - 0.5) * factor + 0.5 + bias
    if (invert) y = 1 - y
    luma[i] = y < 0 ? 0 : y > 1 ? 1 : y
  }
  return luma
}

/** Fast two-pass separable box blur for a 0..1 float field (edge halo & Mustang stardust scatter). */
function blurField(field: Float32Array, w: number, h: number, radius: number) {
  const r = Math.min(36, Math.max(2, Math.round(radius)))
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const row = y * w
    let acc = 0
    for (let x = -r; x <= r; x++) acc += field[row + Math.min(w - 1, Math.max(0, x))]
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / (r * 2 + 1)
      acc += field[row + Math.min(w - 1, x + r + 1)] - field[row + Math.max(0, x - r)]
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / (r * 2 + 1)
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]
    }
  }
  return out
}

/**
 * Applies an editorial colour-grade / atmospheric gradient map to the base image before the
 * procedural overlay so neutral architectural photos immediately enter Executive Orange (Mustang),
 * Opacity Glow, Advisory Paper or Graphite Noir looks.
 */
function applyEditorialGrade(src: ImageData, grade: EffectGrade, strength: number): ImageData {
  if (grade === 'none' || strength <= 0) return src
  const { width: w, height: h, data } = src
  const out = new Uint8ClampedArray(data.length)
  const blend = Math.min(1, Math.max(0, strength / 100))

  for (let y = 0; y < h; y++) {
    const ny = h > 1 ? y / (h - 1) : 0
    for (let x = 0; x < w; x++) {
      const nx = w > 1 ? x / (w - 1) : 0
      const o = (y * w + x) * 4
      const sr = data[o], sg = data[o + 1], sb = data[o + 2], sa = data[o + 3]
      const a = sa / 255
      const lum = ((0.2126 * sr + 0.7152 * sg + 0.0722 * sb) / 255) * a + (1 - a)
      let tr = sr, tg = sg, tb = sb

      if (grade === 'executive-orange') {
        // Luminous Mustang Orange-to-Vermilion vertical field with deep warm charcoal silhouettes.
        const bgR = 252 - ny * 22
        const bgG = 122 - ny * 68
        const bgB = 26 - ny * 12
        const shR = 20, shG = 14, shB = 12
        const t = Math.pow(lum, 0.85)
        tr = shR + (bgR - shR) * t
        tg = shG + (bgG - shG) * t
        tb = shB + (bgB - shB) * t
      } else if (grade === 'opacity-glow') {
        // Multi-stop atmospheric mesh field (indigo top → coral-rose center → warm amber right → muted teal bottom-left).
        const topR = 92 + nx * 16, topG = 104 + nx * 8, topB = 178 - nx * 10
        const midR = 236 + nx * 12, midG = 88 + nx * 62, midB = 126 - nx * 24
        const botR = 114 + nx * 126, botG = 154 - nx * 26, botB = 160 - nx * 46
        let fieldR: number, fieldG: number, fieldB: number
        if (ny < 0.5) {
          const k = ny * 2
          fieldR = topR + (midR - topR) * k
          fieldG = topG + (midG - topG) * k
          fieldB = topB + (midB - topB) * k
        } else {
          const k = (ny - 0.5) * 2
          fieldR = midR + (botR - midR) * k
          fieldG = midG + (botG - midG) * k
          fieldB = midB + (botB - midB) * k
        }
        // Silhouette harmonizes into deep warm crimson-plum inside the atmospheric glow (Opacity look).
        const silR = 198 * (0.4 + 0.6 * nx), silG = 46 + 22 * (1 - ny), silB = 78 + 38 * (1 - nx)
        const t = Math.pow(lum, 0.92)
        tr = silR + (fieldR - silR) * t
        tg = silG + (fieldG - silG) * t
        tb = silB + (fieldB - silB) * t
      } else if (grade === 'advisory-paper') {
        // Advisory editorial print: #010D3D shadows → #E6E7E0 mid → #F5F4ED paper highlights.
        if (lum < 0.55) {
          const k = lum / 0.55
          tr = 1 + (230 - 1) * k
          tg = 13 + (231 - 13) * k
          tb = 61 + (224 - 61) * k
        } else {
          const k = (lum - 0.55) / 0.45
          tr = 230 + (245 - 230) * k
          tg = 231 + (244 - 231) * k
          tb = 224 + (237 - 224) * k
        }
      } else if (grade === 'graphite-noir') {
        // Executive dark stone monochrome: #141312 shadows → #D9D7CF warm stone highlights.
        const t = Math.pow(lum, 1.05)
        tr = 20 + (217 - 20) * t
        tg = 19 + (215 - 19) * t
        tb = 18 + (207 - 18) * t
      }

      out[o] = clamp255(sr + (tr - sr) * blend)
      out[o + 1] = clamp255(sg + (tg - sg) * blend)
      out[o + 2] = clamp255(sb + (tb - sb) * blend)
      out[o + 3] = sa
    }
  }
  return new ImageData(out, w, h)
}

function computeSobelEdges(luma: Float32Array, w: number, h: number, haloRadius = 0) {
  const edges = new Float32Array(w * h)
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const tl = luma[i - w - 1], tc = luma[i - w], tr = luma[i - w + 1]
      const ml = luma[i - 1], mr = luma[i + 1]
      const bl = luma[i + w - 1], bc = luma[i + w], br = luma[i + w + 1]
      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br
      const mag = Math.min(1, Math.sqrt(gx * gx + gy * gy) * 1.4)
      edges[i] = mag
    }
  }
  if (haloRadius < 1) return edges
  const blur = blurField(edges, w, h, haloRadius)
  const out = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) {
    out[i] = Math.min(1, Math.max(edges[i], blur[i] * 2.2))
  }
  return out
}

/** Returns ink density [0..1] at cell average, honouring mask mode (`full`, `edges`, `shadows`, `highlights`). */
function inkStrength(avgLuma: number, edgeVal: number, mask: EffectParams['mask']) {
  if (mask === 'edges') return Math.min(1, Math.max(0, (edgeVal - 0.05) * 1.45))
  if (mask === 'shadows') {
    const darkness = 1 - avgLuma
    return darkness < 0.24 ? 0 : Math.min(1, (darkness - 0.24) * 1.45)
  }
  if (mask === 'highlights') {
    return avgLuma < 0.52 ? 0 : Math.min(1, (avgLuma - 0.52) * 2.1)
  }
  return 1 - avgLuma
}

/** Samples cell-wide average luma, blended edge response, and alpha so thin contours are never skipped. */
function sampleCell(
  luma: Float32Array,
  edges: Float32Array | null,
  rawData: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  let sumL = 0, sumE = 0, maxE = 0, sumA = 0, n = 0
  for (let y = y0; y < y1; y++) {
    const row = y * w
    for (let x = x0; x < x1; x++) {
      const idx = row + x
      sumL += luma[idx]
      if (edges) {
        const e = edges[idx]
        sumE += e
        if (e > maxE) maxE = e
      }
      sumA += rawData[idx * 4 + 3] / 255
      n++
    }
  }
  const inv = n ? 1 / n : 0
  // Blend cell average & peak edge so the contour stays bold while halo cells step smoothly down to `.` / `:`.
  return {
    luma: sumL * inv,
    edge: edges ? (sumE * inv) * 0.65 + maxE * 0.35 : 0,
    alpha: sumA * inv,
  }
}

/**
 * Renders the procedural effect onto `canvas`.
 * Uses `maxSide` to keep interactive card previews instant (~560 px) and exports razor-sharp (up to 2400 px).
 */
export function renderEffect(source: HTMLImageElement, canvas: HTMLCanvasElement, params: EffectParams, maxSide = 640) {
  const nw = source.naturalWidth || source.width || 1
  const nh = source.naturalHeight || source.height || 1
  const ratio = Math.min(1, maxSide / Math.max(nw, nh))
  const w = Math.max(16, Math.round(nw * ratio))
  const h = Math.max(16, Math.round(nh * ratio))
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return { w, h }

  // Scale resolution-dependent parameters proportionally to width so preview matches full-res export 1:1.
  const unit = w / 1000
  const cell = Math.max(2, Math.round(params.scale * Math.max(0.55, unit)))
  const blurPx = params.motionBlur * Math.max(0.5, unit)
  const offX = Math.round(params.offsetX * Math.max(0.5, unit))
  const offY = Math.round(params.offsetY * Math.max(0.5, unit))

  ctx.clearRect(0, 0, w, h)
  ctx.drawImage(source, 0, 0, w, h)
  const raw = ctx.getImageData(0, 0, w, h)
  const blurredBase = blurPx >= 1 ? applyDirectionalBlur(raw, blurPx, params.motionAngle) : raw
  const baseData = applyEditorialGrade(blurredBase, params.grade, params.gradeStrength)
  // Derive luma from the ungraded (optionally motion-blurred) source so colour grading never destroys edge/shadow masks.
  const lumaSource = blurPx >= 1 && params.composite === 'overlay' ? blurredBase : raw
  const luma = analyzeLuminance(lumaSource, params.contrast, params.threshold, params.invert)
  const haloRadius = params.mode === 'ascii' ? Math.max(4, Math.round(cell * 1.8)) : Math.max(2, Math.round(cell * 1.2))
  const edges = params.mask === 'edges' ? computeSobelEdges(luma, w, h, haloRadius) : null
  // Optional organic stardust scatter halo (Mustang-style fading pixel trail beyond the subject edge).
  let scatterField: Float32Array | null = null
  if (params.scatter > 0 && (params.mode === 'stipple' || params.mode === 'bayer')) {
    const dark = new Float32Array(w * h)
    for (let i = 0; i < w * h; i++) dark[i] = inkStrength(luma[i], edges ? edges[i] : 0, params.mask)
    scatterField = blurField(dark, w, h, Math.max(4, Math.round((params.scatter / 100) * cell * 4.5)))
  }

  const [fgR, fgG, fgB] = parseHex(params.fg)
  const [bgR, bgG, bgB] = parseHex(params.bg)

  // Build the effect layer onto an offscreen canvas so Offset Overlay compositing works for EVERY mode!
  const layer = document.createElement('canvas')
  layer.width = w
  layer.height = h
  const lctx = layer.getContext('2d', { willReadFrequently: true })!

  if (params.mode === 'duotone') {
    const out = new ImageData(w, h)
    for (let i = 0; i < w * h; i++) {
      const t = luma[i] // 0 = dark (fg), 1 = light (bg)
      const o = i * 4
      out.data[o] = Math.round(fgR + (bgR - fgR) * t)
      out.data[o + 1] = Math.round(fgG + (bgG - fgG) * t)
      out.data[o + 2] = Math.round(fgB + (bgB - fgB) * t)
      out.data[o + 3] = params.transparentBg && params.composite === 'replace'
        ? Math.round((1 - t) * raw.data[o + 3])
        : raw.data[o + 3]
    }
    lctx.putImageData(out, 0, 0)
  } else if (params.mode === 'bayer' || params.mode === 'floyd') {
    const cols = Math.max(1, Math.ceil(w / cell))
    const rows = Math.max(1, Math.ceil(h / cell))
    const grid = new Float32Array(cols * rows)
    const alphaGrid = new Float32Array(cols * rows)
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const y0 = gy * cell, y1 = Math.min(h, y0 + cell)
        const x0 = gx * cell, x1 = Math.min(w, x0 + cell)
        const sCell = sampleCell(luma, edges, raw.data, w, h, x0, y0, x1, y1)
        const gi = gy * cols + gx
        grid[gi] = inkStrength(sCell.luma, sCell.edge, params.mask)
        alphaGrid[gi] = sCell.alpha
      }
    }
    const on = new Uint8Array(cols * rows)
    if (params.mode === 'bayer') {
      for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
          const gi = gy * cols + gx
          const bayer = (BAYER_8[(gy & 7) * 8 + (gx & 7)] + 0.5) / 64
          on[gi] = grid[gi] > bayer && alphaGrid[gi] > 0.15 ? 1 : 0
        }
      }
    } else {
      // Floyd-Steinberg error diffusion on the downsampled pitch grid.
      const err = Float32Array.from(grid)
      for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
          const gi = gy * cols + gx
          const old = err[gi]
          const val = old >= 0.5 && alphaGrid[gi] > 0.15 ? 1 : 0
          on[gi] = val
          const delta = old - val
          if (gx + 1 < cols) err[gi + 1] += delta * (7 / 16)
          if (gy + 1 < rows) {
            if (gx > 0) err[gi + cols - 1] += delta * (3 / 16)
            err[gi + cols] += delta * (5 / 16)
            if (gx + 1 < cols) err[gi + cols + 1] += delta * (1 / 16)
          }
        }
      }
    }
    lctx.fillStyle = params.fg
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        if (on[gy * cols + gx]) lctx.fillRect(gx * cell, gy * cell, cell, cell)
      }
    }
  } else if (params.mode === 'stipple' || params.mode === 'halftone') {
    const pitch = Math.max(3, cell)
    const cols = Math.ceil(w / pitch)
    const rows = Math.ceil(h / pitch)
    lctx.fillStyle = params.fg
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const y0 = gy * pitch, y1 = Math.min(h, y0 + pitch)
        const x0 = gx * pitch, x1 = Math.min(w, x0 + pitch)
        const sCell = sampleCell(luma, edges, raw.data, w, h, x0, y0, x1, y1)
        if (sCell.alpha < 0.15) continue
        let s = inkStrength(sCell.luma, sCell.edge, params.mask)
        if (scatterField && params.mode === 'stipple') {
          const cx = Math.min(w - 1, Math.floor((x0 + x1) / 2))
          const cy = Math.min(h - 1, Math.floor((y0 + y1) / 2))
          const halo = scatterField[cy * w + cx] * (params.scatter / 100) * 0.78
          const jitter = (hashNoise(gx * 13 + 7, gy * 19 + 3) + 1) * 0.5
          if (halo > 0.08 && jitter > 0.42) s = Math.max(s, halo * jitter)
        }
        if (s <= 0.06) continue
        if (params.mode === 'stipple') {
          // Crisp micro-square matrix dots (Mustang-style digital stipple) modulated by Bayer so
          // the blurred base subject remains vividly visible through the shimmering pixel grid.
          const bayer = (BAYER_8[(gy & 7) * 8 + (gx & 7)] + 0.5) / 64
          const tone = params.composite === 'overlay' ? s * 0.78 : s
          if (tone < bayer) continue
          const size = Math.max(1, Math.round(pitch * (0.34 + 0.36 * s)))
          const pad = Math.floor((pitch - size) / 2)
          lctx.globalAlpha = Math.min(1, 0.3 + s * 0.65)
          lctx.fillRect(gx * pitch + pad, gy * pitch + pad, size, size)
        } else {
          // Classic halftone dot screen with subtle row stagger.
          const stagger = (gy & 1) ? pitch * 0.5 : 0
          const r = (pitch * 0.54) * Math.sqrt(s)
          lctx.beginPath()
          lctx.arc(gx * pitch + stagger, gy * pitch + pitch * 0.5, r, 0, Math.PI * 2)
          lctx.fill()
        }
      }
    }
    lctx.globalAlpha = 1
  } else if (params.mode === 'ascii') {
    const pitch = Math.max(6, Math.round(cell * 1.1))
    const cols = Math.ceil(w / pitch)
    const rows = Math.ceil(h / pitch)
    const chars = params.charset.length >= 2 ? params.charset : ' .:o0'
    lctx.fillStyle = params.fg
    lctx.font = `600 ${Math.round(pitch * 0.94)}px "Geist Mono", ui-monospace, monospace`
    lctx.textAlign = 'center'
    lctx.textBaseline = 'middle'
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const y0 = gy * pitch, y1 = Math.min(h, y0 + pitch)
        const x0 = gx * pitch, x1 = Math.min(w, x0 + pitch)
        const sCell = sampleCell(luma, edges, raw.data, w, h, x0, y0, x1, y1)
        if (sCell.alpha < 0.15) continue
        const s = inkStrength(sCell.luma, sCell.edge, params.mask)
        if (s <= 0.05) continue
        const charIdx = Math.min(chars.length - 1, Math.max(0, Math.floor(s * chars.length)))
        const ch = chars[charIdx]
        if (ch === ' ') continue
        lctx.globalAlpha = Math.min(1, 0.28 + s * 0.78)
        lctx.fillText(ch, (gx + 0.5) * pitch, (gy + 0.5) * pitch)
      }
    }
    lctx.globalAlpha = 1
  }

  // Final composition onto target canvas
  ctx.clearRect(0, 0, w, h)
  if (params.composite === 'overlay') {
    ctx.putImageData(baseData, 0, 0)
    ctx.save()
    ctx.globalAlpha = params.overlayOpacity
    ctx.drawImage(layer, offX, offY)
    ctx.restore()
  } else {
    if (!params.transparentBg && params.mode !== 'duotone') {
      ctx.fillStyle = params.bg
      ctx.fillRect(0, 0, w, h)
    }
    ctx.drawImage(layer, offX, offY)
  }

  // Analog film grain pass
  if (params.grain > 0) {
    const finalImg = ctx.getImageData(0, 0, w, h)
    const d = finalImg.data
    const amp = params.grain * 0.55
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4
        if (d[o + 3] < 8) continue
        const n = hashNoise(x, y) * amp
        d[o] = clamp255(d[o] + n)
        d[o + 1] = clamp255(d[o + 1] + n)
        d[o + 2] = clamp255(d[o + 2] + n)
      }
    }
    ctx.putImageData(finalImg, 0, 0)
  }

  return { w, h }
}

/** Renders the effect at full resolution (up to 2200 px) and returns a PNG Blob + pixel size. */
export async function renderEffectPng(src: string, params: EffectParams, maxSide = 2200): Promise<{ blob: Blob; w: number; h: number }> {
  const source = await loadEffectSource(src)
  const canvas = document.createElement('canvas')
  const { w, h } = renderEffect(source, canvas, params, maxSide)
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((file) => file ? resolve(file) : reject(new Error('PNG-Export fehlgeschlagen.')), 'image/png')
  })
  return { blob, w, h }
}
