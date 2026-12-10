import type { EffectParams } from '../../shared/effects'

/**
 * Generates a self-contained, zero-dependency HTML/JS live web component snippet for the website
 * that reproduces the configured Slate Effect Studio treatment (including editorial colour grading,
 * Bayer/Stipple/Edge-ASCII layers, offset compositing, and pointer-reactive parallax respecting
 * `prefers-reduced-motion`).
 */
export function buildEffectWebSnippet(params: EffectParams, imageSrc = '/assets/motif.png'): string {
  const cfg = JSON.stringify({
    mode: params.mode,
    composite: params.composite,
    mask: params.mask,
    grade: params.grade,
    gradeStrength: params.gradeStrength,
    scale: params.scale,
    threshold: params.threshold,
    contrast: params.contrast,
    invert: params.invert,
    fg: params.fg,
    bg: params.bg,
    transparentBg: params.transparentBg,
    offsetX: params.offsetX,
    offsetY: params.offsetY,
    scatter: params.scatter,
    overlayOpacity: params.overlayOpacity,
    grain: params.grain,
    charset: params.charset,
  }, null, 2)

  return `<!-- Slate Effect Studio · Live Component (${params.preset || params.mode}) -->
<div class="slate-fx" data-src="${imageSrc}" style="position:relative;display:block;overflow:hidden;">
  <canvas class="slate-fx-canvas" style="display:block;width:100%;height:auto;"></canvas>
</div>
<script type="module">
const CONFIG = ${cfg};
const BAYER = [0,32,8,40,2,34,10,42,48,16,56,24,50,18,58,26,12,44,4,36,14,46,6,38,60,28,52,20,62,30,54,22,3,35,11,43,1,33,9,41,51,19,59,27,49,17,57,25,15,47,7,39,13,45,5,37,63,31,55,23,61,29,53,21];

function gradeImage(raw, grade, strength) {
  if (!grade || grade === 'none' || strength <= 0) return raw;
  const { width: w, height: h, data } = raw;
  const out = new Uint8ClampedArray(data.length);
  const blend = Math.min(1, Math.max(0, strength / 100));
  for (let y = 0; y < h; y++) {
    const ny = h > 1 ? y / (h - 1) : 0;
    for (let x = 0; x < w; x++) {
      const nx = w > 1 ? x / (w - 1) : 0;
      const o = (y * w + x) * 4;
      const sr = data[o], sg = data[o + 1], sb = data[o + 2], sa = data[o + 3];
      const a = sa / 255;
      const lum = ((0.2126 * sr + 0.7152 * sg + 0.0722 * sb) / 255) * a + (1 - a);
      let tr = sr, tg = sg, tb = sb;
      if (grade === 'executive-orange') {
        const t = Math.pow(lum, 0.85);
        tr = 20 + ((252 - ny * 22) - 20) * t;
        tg = 14 + ((122 - ny * 68) - 14) * t;
        tb = 12 + ((26 - ny * 12) - 12) * t;
      } else if (grade === 'opacity-glow') {
        const top = [92 + nx * 16, 104 + nx * 8, 178 - nx * 10];
        const mid = [236 + nx * 12, 88 + nx * 62, 126 - nx * 24];
        const bot = [114 + nx * 126, 154 - nx * 26, 160 - nx * 46];
        const k = ny < 0.5 ? ny * 2 : (ny - 0.5) * 2;
        const aC = ny < 0.5 ? top : mid, bC = ny < 0.5 ? mid : bot;
        const field = [aC[0] + (bC[0] - aC[0]) * k, aC[1] + (bC[1] - aC[1]) * k, aC[2] + (bC[2] - aC[2]) * k];
        const sil = [198 * (0.4 + 0.6 * nx), 46 + 22 * (1 - ny), 78 + 38 * (1 - nx)];
        const t = Math.pow(lum, 0.92);
        tr = sil[0] + (field[0] - sil[0]) * t;
        tg = sil[1] + (field[1] - sil[1]) * t;
        tb = sil[2] + (field[2] - sil[2]) * t;
      } else if (grade === 'advisory-paper') {
        const k = lum < 0.55 ? lum / 0.55 : (lum - 0.55) / 0.45;
        tr = lum < 0.55 ? 1 + 229 * k : 230 + 15 * k;
        tg = lum < 0.55 ? 13 + 218 * k : 231 + 13 * k;
        tb = lum < 0.55 ? 61 + 163 * k : 224 + 13 * k;
      } else if (grade === 'graphite-noir') {
        const t = Math.pow(lum, 1.05);
        tr = 20 + 197 * t; tg = 19 + 196 * t; tb = 18 + 189 * t;
      }
      out[o] = Math.max(0, Math.min(255, sr + (tr - sr) * blend));
      out[o + 1] = Math.max(0, Math.min(255, sg + (tg - sg) * blend));
      out[o + 2] = Math.max(0, Math.min(255, sb + (tb - sb) * blend));
      out[o + 3] = sa;
    }
  }
  return new ImageData(out, w, h);
}

export function mountSlateEffect(root, cfg = CONFIG) {
  const canvas = root.querySelector('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = new Image();
  img.crossOrigin = 'anonymous';
  let layer = null, base = null, w = 0, h = 0;

  function drawComposite(dx = 0, dy = 0) {
    if (!layer) return;
    ctx.clearRect(0, 0, w, h);
    if (cfg.composite === 'overlay' && base) {
      ctx.drawImage(base, 0, 0);
      ctx.save();
      ctx.globalAlpha = cfg.overlayOpacity;
      ctx.drawImage(layer, cfg.offsetX + dx, cfg.offsetY + dy);
      ctx.restore();
    } else {
      if (!cfg.transparentBg) { ctx.fillStyle = cfg.bg; ctx.fillRect(0, 0, w, h); }
      ctx.drawImage(layer, cfg.offsetX + dx, cfg.offsetY + dy);
    }
  }

  img.onload = () => {
    const scale = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
    w = canvas.width = Math.round(img.naturalWidth * scale);
    h = canvas.height = Math.round(img.naturalHeight * scale);
    base = document.createElement('canvas'); base.width = w; base.height = h;
    const bctx = base.getContext('2d', { willReadFrequently: true });
    bctx.drawImage(img, 0, 0, w, h);
    const raw = bctx.getImageData(0, 0, w, h);
    bctx.putImageData(gradeImage(raw, cfg.grade, cfg.gradeStrength), 0, 0);
    const luma = new Float32Array(w * h);
    const factor = (100 + cfg.contrast * 1.4) / 100;
    const bias = cfg.threshold / 200;
    for (let i = 0; i < w * h; i++) {
      const o = i * 4, a = raw.data[o + 3] / 255;
      let y = ((0.2126 * raw.data[o] + 0.7152 * raw.data[o + 1] + 0.0722 * raw.data[o + 2]) / 255) * a + (1 - a);
      y = (y - 0.5) * factor + 0.5 + bias;
      if (cfg.invert) y = 1 - y;
      luma[i] = Math.max(0, Math.min(1, y));
    }
    let edges = null;
    if (cfg.mask === 'edges') {
      edges = new Float32Array(w * h);
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx = -luma[i - w - 1] + luma[i - w + 1] - 2 * luma[i - 1] + 2 * luma[i + 1] - luma[i + w - 1] + luma[i + w + 1];
        const gy = -luma[i - w - 1] - 2 * luma[i - w] - luma[i - w + 1] + luma[i + w - 1] + 2 * luma[i + w] + luma[i + w + 1];
        edges[i] = Math.min(1, Math.hypot(gx, gy) * 1.4);
      }
    }
    const strength = (x0, y0, x1, y1) => {
      let sL = 0, sE = 0, mE = 0, n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = y * w + x; sL += luma[i]; n++;
        if (edges) { sE += edges[i]; if (edges[i] > mE) mE = edges[i]; }
      }
      const avgL = sL / (n || 1), eVal = edges ? (sE / (n || 1)) * 0.65 + mE * 0.35 : 0;
      if (cfg.mask === 'edges') return Math.min(1, Math.max(0, (eVal - 0.05) * 1.45));
      if (cfg.mask === 'shadows') return (1 - avgL) < 0.24 ? 0 : Math.min(1, ((1 - avgL) - 0.24) * 1.45);
      if (cfg.mask === 'highlights') return avgL < 0.52 ? 0 : Math.min(1, (avgL - 0.52) * 2.1);
      return 1 - avgL;
    };
    layer = document.createElement('canvas'); layer.width = w; layer.height = h;
    const lctx = layer.getContext('2d');
    const cell = Math.max(2, Math.round(cfg.scale * Math.max(0.55, w / 1000)));
    lctx.fillStyle = cfg.fg;
    if (cfg.mode === 'ascii') {
      const pitch = Math.max(6, Math.round(cell * 1.1));
      lctx.font = '600 ' + Math.round(pitch * 0.94) + 'px "Geist Mono", monospace';
      lctx.textAlign = 'center'; lctx.textBaseline = 'middle';
      for (let gy = 0; gy < Math.ceil(h / pitch); gy++) for (let gx = 0; gx < Math.ceil(w / pitch); gx++) {
        const s = strength(gx * pitch, gy * pitch, Math.min(w, (gx + 1) * pitch), Math.min(h, (gy + 1) * pitch));
        if (s <= 0.05) continue;
        const ch = cfg.charset[Math.min(cfg.charset.length - 1, Math.floor(s * cfg.charset.length))];
        if (ch && ch !== ' ') { lctx.globalAlpha = Math.min(1, 0.28 + s * 0.78); lctx.fillText(ch, (gx + .5) * pitch, (gy + .5) * pitch); }
      }
    } else {
      const pitch = cfg.mode === 'stipple' ? Math.max(3, cell) : cell;
      for (let gy = 0; gy < Math.ceil(h / pitch); gy++) for (let gx = 0; gx < Math.ceil(w / pitch); gx++) {
        const s = strength(gx * pitch, gy * pitch, Math.min(w, (gx + 1) * pitch), Math.min(h, (gy + 1) * pitch));
        const b = (BAYER[(gy & 7) * 8 + (gx & 7)] + .5) / 64;
        if (cfg.mode === 'stipple') {
          if ((cfg.composite === 'overlay' ? s * 0.78 : s) < b) continue;
          const sz = Math.max(1, Math.round(pitch * (0.34 + 0.36 * s)));
          const pad = Math.floor((pitch - sz) / 2);
          lctx.globalAlpha = Math.min(1, 0.3 + s * 0.65);
          lctx.fillRect(gx * pitch + pad, gy * pitch + pad, sz, sz);
        } else if (s > b) {
          lctx.fillRect(gx * pitch, gy * pitch, pitch, pitch);
        }
      }
    }
    lctx.globalAlpha = 1;
    drawComposite(0, 0);
  };
  img.src = root.dataset.src;

  if (!matchMedia('(prefers-reduced-motion: reduce)').matches && cfg.composite === 'overlay') {
    root.addEventListener('pointermove', (e) => {
      const r = root.getBoundingClientRect();
      const nx = ((e.clientX - r.left) / r.width - 0.5) * 8;
      const ny = ((e.clientY - r.top) / r.height - 0.5) * 6;
      drawComposite(Math.round(nx), Math.round(ny));
    });
    root.addEventListener('pointerleave', () => drawComposite(0, 0));
  }
}

document.querySelectorAll('.slate-fx').forEach((el) => mountSlateEffect(el));
</script>
`
}

/** Wraps the live Effect Studio snippet in a self-contained HTML document ready to embed on the canvas. */
export function buildStandaloneEffectHtml(params: EffectParams, imageSrc: string, title = 'Effekt Live'): string {
  const bg = params.composite === 'replace' && params.transparentBg ? 'transparent' : params.bg
  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${title.replace(/[<>&"]/g, '')}</title>
  <link rel="stylesheet" href="/fonts/geist.css" />
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: ${bg}; display: grid; place-items: center; overflow: hidden; }
    .slate-fx { width: 100%; height: 100%; display: grid; place-items: center; }
    .slate-fx canvas { max-width: 100%; max-height: 100%; width: auto !important; height: auto !important; object-fit: contain; }
  </style>
</head>
<body>
${buildEffectWebSnippet(params, imageSrc)}
</body>
</html>
`
}
