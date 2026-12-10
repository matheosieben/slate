// Slate app icon generator. Current icon (`glass`, light): a frosted glass tile in the macOS icon
// shape (continuous corners) with gloss; on it, crisp and glossy, an outlined blue frame bottom-left
// on Slate's dot grid and Slate's toolbar cursor (white rim) dragging its top-right handle, with a
// blurred blue glow beneath. Older layouts (`frost`, `flat`, `well`, `full`) stay for previews.
// Usage: npm run icon  → icon/slate-{light,dark}.{svg,png}, icon/Slate.icns (light),
//        public/favicon.svg (also the board-menu logo), public/favicon-32.png, public/apple-touch-icon.png.
// Install into the launcher: cp icon/Slate.icns <Slate.app>/Contents/Resources/applet.icns
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const DIR = dirname(fileURLToPath(import.meta.url))
const PUBLIC = join(DIR, '..', 'public')
const CURSOR = 'M4.04 4.69a.5.5 0 0 1 .65-.65l16 6.5a.5.5 0 0 1-.06.95l-6.13 1.58a2 2 0 0 0-1.44 1.44l-1.58 6.12a.5.5 0 0 1-.95.07z'
const THEMES = {
  dark: { tile: ['#3C3D41', '#2A2B2E', '#1E1F21'], glow: .09, rim: [.34, .10, .26], rimColor: '#fff',
    well: ['#151517', '#1C1D1F'], lipTop: ['#000', .5], lipBottom: ['#fff', .22], inset: .85, drop: .5,
    cursorFill: '#1B1C1F', cursorStroke: '#C9CACD', cursorShadow: .6, frameFill: .10, flat: '#161618', dots: 'rgba(255,255,255,.13)' },
  light: { tile: ['#FFFFFF', '#F1F1F3', '#E2E3E6'], glow: .6, rim: [.9, .4, .7], rimColor: '#fff',
    well: ['#D9DADE', '#E4E5E8'], lipTop: ['#000', .18], lipBottom: ['#fff', 1], inset: .28, drop: .22,
    cursorFill: '#FFFFFF', cursorStroke: '#3A3B3F', cursorShadow: .25, frameFill: .12, flat: '#EEEFF1', dots: 'rgba(0,0,0,.12)' },
}
/** The icon as an SVG string for one theme. */
// Layouts: `well` = low engraved strip, `full` = square well over the whole tile, `flat` = no well:
// one even colour; the frame sits bottom-left, its corner concentric with the tile's (same inset
// from the left and bottom edge: 170 px) and on Slate's canvas dot grid (every 48 px, aligned to that corner).
// `flat` is the app icon and favicon.
const LAYOUTS = {
  well: { well: { x: 182, y: 520, w: 660, h: 318, r: 112 }, frame: { x: 262, y: 600, s: 158 }, cursor: 5.6, handle: 32, line: 8 },
  full: { well: { x: 172, y: 172, w: 680, h: 680, r: 150 }, frame: { x: 300, y: 340, s: 330 }, cursor: 10, handle: 50, line: 13 },
  flat: { well: null, frame: { x: 270, y: 424, s: 330 }, cursor: 10, handle: 50, line: 13, dots: 48 },
  frost: { frost: true, frame: { x: 270, y: 424, s: 330 }, cursor: 10.5, handle: 50, line: 18, dots: 48 },
  // `glass` (the app icon): the frost tile, but frame and cursor crisp on top of the glass – blue
  // gradient, a specular glass edge and a soft lift shadow; only the glow beneath stays blurred.
  glass: { frost: true, sharp: true, frame: { x: 270, y: 424, s: 330 }, cursor: 10.5, handle: 52, line: 22, dots: 48 },
}

// Frosted glass (`frost`): milky tile with grain and a tinted glass edge; frame and cursor sit
// behind the glass – soft, in a deeper blue than the UI accent.
const FROST = {
  dark: { base: ['#262A31', '#181B20', '#111316'], edge: ['#3B82F6', '#56C2EA'], edgeOpacity: .55, corner: .35, rim: .28, shade: .5,
    blue: '#2F86F0', blueDeep: '#2266D8', blueLight: '#6AB0FF', glow: .5, grain: .018, dots: 'rgba(255,255,255,.10)', drop: .55 },
  light: { base: ['#F3F7F9', '#E6EDF1', '#D9E2E8'], edge: ['#4A8CF0', '#8FD8EE'], edgeOpacity: .9, corner: .65, rim: .9, shade: .12,
    blue: '#2A7DE8', blueDeep: '#1A56C8', blueLight: '#4FA0FF', glow: .45, grain: .03, dots: 'rgba(30,60,90,.10)', drop: .2 },
}

/**
 * macOS app icon shape: the 824 px tile (100…924) with straight sides and continuous ("smoothed")
 * corners – radius 185 px with 60 % corner smoothing, the geometry of Apple's icon template
 * (formulas as in Figma's corner smoothing / the figma-squircle package).
 */
function squircle(x0 = 100, y0 = 100, size = 824, radius = 185, smoothing = .6) {
  const rad = (deg) => deg * Math.PI / 180
  const p = Math.min((1 + smoothing) * radius, size / 2)
  const arcMeasure = 90 * (1 - smoothing)
  const arc = Math.sin(rad(arcMeasure / 2)) * radius * Math.SQRT2
  const alpha = (90 - arcMeasure) / 2
  const p3p4 = radius * Math.tan(rad(alpha / 2))
  const beta = 45 * smoothing
  const c = p3p4 * Math.cos(rad(beta))
  const d = c * Math.tan(rad(beta))
  const b = (p - arc - c - d) / 3
  const a = 2 * b
  // Top-right corner, relative commands; the other corners are the same turned by 90° steps.
  const corner = [['c', [a, 0, a + b, 0, a + b + c, d]], ['a', [radius, radius, 0, 0, 1, arc, arc]], ['c', [d, c, d, b + c, d, a + b + c]]]
  const turn = (x, y, k) => { for (let i = 0; i < k; i++) [x, y] = [-y, x]; return [x, y] }
  const draw = (k) => corner.map(([cmd, v]) => {
    if (cmd === 'a') { const [ex, ey] = turn(v[5], v[6], k); return `a${v.slice(0, 5).join(' ')} ${ex.toFixed(2)} ${ey.toFixed(2)}` }
    const out = []
    for (let i = 0; i < v.length; i += 2) out.push(...turn(v[i], v[i + 1], k).map((n) => n.toFixed(2)))
    return `c${out.join(' ')}`
  }).join('')
  const x1 = x0 + size, y1 = y0 + size
  return `M${x0 + p} ${y0}L${x1 - p} ${y0}${draw(0)}L${x1} ${y1 - p}${draw(1)}L${x0 + p} ${y1}${draw(2)}L${x0} ${y0 + p}${draw(3)}Z`
}

/**
 * Frosted glass icon with macOS gloss. `small` (16–32 px): no grain or dots, less blur and bolder
 * lines, so the motif stays crisp at Finder/tab size. `shadow: false` for favicons.
 */
function frostSvg(C, L, { small = false, shadow = true } = {}) {
  const F = L.frame
  const S = L.cursor
  const k = L.handle
  const line = small ? L.line * 1.6 : L.line
  const handle = (x, y) => `<rect x="${x - k / 2}" y="${y - k / 2}" width="${k}" height="${k}" rx="${k / 5}"/>`
  // Frame and handles are outlines only (handles filled with the glass colour); the cursor is solid.
  // `gap`: a ring in the glass colour around the cursor, so it stays apart from the frame corner.
  const motif = (stroke, fill, gap) => `
    <rect x="${F.x}" y="${F.y}" width="${F.s}" height="${F.s}" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="${line}"/>
    <g fill="${C.base[1]}" stroke="${stroke}" stroke-width="${line * .8}">${handle(F.x, F.y)}${handle(F.x + F.s, F.y)}${handle(F.x, F.y + F.s)}${handle(F.x + F.s, F.y + F.s)}</g>
    <g transform="translate(${F.x + F.s - 4.6 * S + 10} ${F.y - 4.6 * S + 10}) scale(${S})">
      ${gap ? `<path d="${CURSOR}" fill="none" stroke="${gap}" stroke-width="${44 / S}" stroke-linejoin="round"/>` : ''}
      <path d="${CURSOR}" fill="${stroke}" stroke="${stroke}" stroke-width="${16 / S}" stroke-linejoin="round"/>
    </g>`
  // Crisp motif (`sharp`): gradient strokes, glass-white handles; the cursor has a white rim like the
  // macOS pointer, so it reads on its own at the frame corner.
  const cursorAt = `translate(${F.x + F.s - 4.6 * S + 10} ${F.y - 4.6 * S + 10}) scale(${S})`
  const sharpLine = small ? L.line * 1.4 : L.line
  const sharp = (paint) => `
    <rect x="${F.x}" y="${F.y}" width="${F.s}" height="${F.s}" rx="12" fill="none" stroke="${paint ?? 'url(#fg)'}" stroke-width="${sharpLine}"/>
    <g fill="${paint ?? '#FAFCFF'}" stroke="${paint ?? 'url(#fg)'}" stroke-width="${sharpLine * .7}">${handle(F.x, F.y)}${handle(F.x + F.s, F.y)}${handle(F.x, F.y + F.s)}${handle(F.x + F.s, F.y + F.s)}</g>
    <g transform="${cursorAt}">
      <path d="${CURSOR}" fill="${paint ?? '#FAFCFF'}" stroke="${paint ?? '#FAFCFF'}" stroke-width="${(small ? 40 : 30) / S}" stroke-linejoin="round"/>
      <path d="${CURSOR}" fill="${paint ?? 'url(#cg)'}" stroke="${paint ?? 'url(#cg)'}" stroke-width="${6 / S}" stroke-linejoin="round"/>
    </g>`
  const tile = `d="${squircle()}"`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs>
  <clipPath id="tc"><path ${tile}/></clipPath>
  <linearGradient id="base" x1=".15" y1="0" x2=".85" y2="1"><stop offset="0" stop-color="${C.base[0]}"/><stop offset=".55" stop-color="${C.base[1]}"/><stop offset="1" stop-color="${C.base[2]}"/></linearGradient>
  <linearGradient id="edge" x1="0" y1=".2" x2="1" y2=".8"><stop offset="0" stop-color="${C.edge[0]}"/><stop offset=".45" stop-color="${C.edge[1]}" stop-opacity=".7"/><stop offset="1" stop-color="${C.edge[1]}" stop-opacity="0"/></linearGradient>
  <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset=".18" stop-color="#fff" stop-opacity=".55"/><stop offset=".5" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity=".45"/></linearGradient>
  <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="${C.shade}"/></linearGradient>
  <!-- Gloss (macOS icon sheen): bright top fading out, a soft specular dome at the top edge, a faint bounce light at the bottom. -->
  <linearGradient id="gloss" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".42" stop-color="#fff" stop-opacity=".06"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/></linearGradient>
  <radialGradient id="spec" cx=".5" cy="0" r=".75" fx=".42" fy="0"><stop offset="0" stop-color="#fff" stop-opacity=".7"/><stop offset=".55" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  <linearGradient id="lowlight" x1="0" y1="0" x2="0" y2="1"><stop offset=".75" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".35"/></linearGradient>
  <pattern id="dots" patternUnits="userSpaceOnUse" width="${L.dots}" height="${L.dots}" x="${F.x - L.dots / 2}" y="${F.y + F.s - L.dots / 2}"><circle cx="${L.dots / 2}" cy="${L.dots / 2}" r="3.5" fill="${C.dots}"/></pattern>
  <filter id="drop" x="-25%" y="-20%" width="150%" height="160%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#0B1A2E" flood-opacity="${C.drop}"/></filter>
  <filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${small ? 4 : 8}"/></filter>
  <filter id="haze" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${small ? 30 : 46}"/></filter>
  <filter id="edgeblur" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="22"/></filter>
  <!-- Corner frost: a large blurred blue bloom coming in from the left / top-left. -->
  <radialGradient id="corner"><stop offset="0" stop-color="${C.edge[0]}"/><stop offset=".55" stop-color="${C.edge[0]}" stop-opacity=".55"/><stop offset="1" stop-color="${C.edge[1]}" stop-opacity="0"/></radialGradient>
  <filter id="cornerblur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${small ? 40 : 60}"/></filter>
  <filter id="dotblur"><feGaussianBlur stdDeviation="1.6"/></filter>
  <filter id="grain" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="7" result="n"/>
    <feColorMatrix in="n" type="matrix" values="0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  0 0 0 ${C.grain * 14} -${C.grain * 5}"/></filter>
  <linearGradient id="fg" gradientUnits="userSpaceOnUse" x1="0" y1="${F.y - 40}" x2="0" y2="${F.y + F.s + 40}"><stop offset="0" stop-color="${C.blueLight}"/><stop offset="1" stop-color="${C.blueDeep}"/></linearGradient>
  <linearGradient id="cg" x1=".1" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="${C.blueLight}"/><stop offset="1" stop-color="${C.blueDeep}"/></linearGradient>
  <!-- Glass edge: specular light from the top left on the motif's own (blurred) alpha. -->
  <filter id="glass" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
    <feGaussianBlur in="SourceAlpha" stdDeviation="${small ? 3 : 4}" result="b"/>
    <feSpecularLighting in="b" surfaceScale="${small ? 3 : 4}" specularConstant=".8" specularExponent="30" lighting-color="#fff" result="s">
      <feDistantLight azimuth="225" elevation="52"/>
    </feSpecularLighting>
    <feComposite in="s" in2="SourceAlpha" operator="in" result="si"/>
    <feComposite in="SourceGraphic" in2="si" operator="arithmetic" k1="0" k2="1" k3=".35" k4="0"/>
  </filter>
  <!-- Lift: a soft blue shadow under the motif (shadow only). -->
  <filter id="lift" x="-20%" y="-20%" width="140%" height="150%">
    <feGaussianBlur in="SourceAlpha" stdDeviation="${small ? 5 : 9}"/><feOffset dy="${small ? 6 : 10}" result="o"/>
    <feFlood flood-color="${C.blueDeep}" flood-opacity=".38"/><feComposite in2="o" operator="in"/>
  </filter>
</defs>
<path ${tile} fill="url(#base)"${shadow ? ' filter="url(#drop)"' : ''}/>
<g clip-path="url(#tc)">
  ${small ? '' : `<path ${tile} fill="url(#dots)" filter="url(#dotblur)"/>`}
  <g filter="url(#haze)" opacity="${C.glow}">${motif(C.blue, 'none')}</g>
  <g filter="url(#soft)"${L.sharp ? ' opacity=".4"' : ''}>${motif(C.blueDeep, 'none', C.base[1])}</g>
  <path ${tile} fill="none" stroke="url(#edge)" stroke-width="70" opacity="${C.edgeOpacity}" filter="url(#edgeblur)"/>
  <g filter="url(#cornerblur)" opacity="${C.corner}">
    <ellipse cx="110" cy="300" rx="250" ry="420" transform="rotate(28 110 300)" fill="url(#corner)"/>
    <ellipse cx="240" cy="110" rx="300" ry="150" transform="rotate(-12 240 110)" fill="url(#corner)" opacity=".9"/>
  </g>
  <path ${tile} fill="url(#shade)"/>
  <path ${tile} fill="url(#gloss)"/>
  <ellipse cx="512" cy="100" rx="470" ry="300" fill="url(#spec)" opacity=".55"/>
  <path ${tile} fill="url(#lowlight)"/>
  ${L.sharp ? `<g filter="url(#lift)">${sharp('#000')}</g><g filter="url(#glass)">${sharp()}</g>` : ''}
  ${small ? '' : `<path ${tile} fill="#fff" filter="url(#grain)"/>`}
  <path ${tile} fill="none" stroke="url(#rim)" stroke-width="${small ? 14 : 8}"/>
</g>
<path ${tile} fill="none" stroke="#0B1A2E" stroke-opacity=".10" stroke-width="2"/>
</svg>`
}

function iconSvg(T, L = LAYOUTS.glass, options = {}) {
  if (L.frost) return frostSvg(FROST[T === THEMES.light ? 'light' : 'dark'], L, options)
  const WELL = L.well
  const F = L.frame                               // blue frame (square)
  const S = L.cursor                              // cursor scale (24-grid → px)
  const k = L.handle
  const handle = (x, y) => `<rect x="${x - k / 2}" y="${y - k / 2}" width="${k}" height="${k}" rx="${Math.round(k / 6)}" fill="#fff" stroke="#0D99FF" stroke-width="${L.line}"/>`
  const inner = `
  <rect x="${F.x}" y="${F.y}" width="${F.s}" height="${F.s}" fill="rgba(13,153,255,${T.frameFill})" stroke="#0D99FF" stroke-width="${L.line}"/>
    ${handle(F.x, F.y)}${handle(F.x + F.s, F.y)}${handle(F.x, F.y + F.s)}${handle(F.x + F.s, F.y + F.s)}
  <g transform="translate(${F.x + F.s - 4.6 * S + 6} ${F.y - 4.6 * S + 6}) scale(${S})" filter="url(#cs)">
      <path d="${CURSOR}" fill="${T.cursorFill}" stroke="${T.cursorStroke}" stroke-width="${(L.line * 1.5) / S}" stroke-linejoin="round" stroke-linecap="round"/>
  </g>`
  if (!WELL) return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs>
  <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${T.rimColor}" stop-opacity="${T.rim[0] * .6}"/><stop offset=".45" stop-color="${T.rimColor}" stop-opacity="${T.rim[1] * .6}"/><stop offset="1" stop-color="${T.rimColor}" stop-opacity="${T.rim[2] * .6}"/></linearGradient>
  <filter id="drop" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="16" stdDeviation="20" flood-opacity="${T.drop}"/></filter>
  <filter id="cs" x="-100%" y="-100%" width="300%" height="300%"><feDropShadow dx="${2 / S}" dy="${6 / S}" stdDeviation="${7 / S}" flood-opacity="${T.cursorShadow}"/></filter>
  ${L.dots ? `<pattern id="dots" patternUnits="userSpaceOnUse" width="${L.dots}" height="${L.dots}" x="${F.x - L.dots / 2}" y="${F.y + F.s - L.dots / 2}"><circle cx="${L.dots / 2}" cy="${L.dots / 2}" r="3.5" fill="${T.dots}"/></pattern>` : ''}
</defs>
<rect x="100" y="100" width="824" height="824" rx="186" fill="${T.flat}" filter="url(#drop)"/>
${L.dots ? '<rect x="100" y="100" width="824" height="824" rx="186" fill="url(#dots)"/>' : ''}
<rect x="102" y="102" width="820" height="820" rx="184" fill="none" stroke="url(#rim)" stroke-width="4"/>
${inner}
</svg>`
  const { x, y, w, h, r } = WELL
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs>
  <linearGradient id="tile" x1=".2" y1="0" x2=".8" y2="1"><stop offset="0" stop-color="${T.tile[0]}"/><stop offset=".5" stop-color="${T.tile[1]}"/><stop offset="1" stop-color="${T.tile[2]}"/></linearGradient>
  <radialGradient id="glow" cx=".62" cy=".12" r=".75"><stop offset="0" stop-color="#fff" stop-opacity="${T.glow}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${T.rimColor}" stop-opacity="${T.rim[0]}"/><stop offset=".45" stop-color="${T.rimColor}" stop-opacity="${T.rim[1]}"/><stop offset="1" stop-color="${T.rimColor}" stop-opacity="${T.rim[2]}"/></linearGradient>
  <linearGradient id="well" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${T.well[0]}"/><stop offset="1" stop-color="${T.well[1]}"/></linearGradient>
  <linearGradient id="lip" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${T.lipTop[0]}" stop-opacity="${T.lipTop[1]}"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="${T.lipBottom[0]}" stop-opacity="${T.lipBottom[1]}"/></linearGradient>
  <filter id="drop" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="16" stdDeviation="20" flood-opacity="${T.drop}"/></filter>
  <filter id="inset" x="-10%" y="-20%" width="120%" height="140%">
      <feFlood flood-color="#000" flood-opacity="${T.inset}"/><feComposite in2="SourceAlpha" operator="out"/>
      <feOffset dx="4" dy="14"/><feGaussianBlur stdDeviation="14"/><feComposite in2="SourceAlpha" operator="in"/></filter>
  <filter id="cs" x="-100%" y="-100%" width="300%" height="300%"><feDropShadow dx="${2 / S}" dy="${6 / S}" stdDeviation="${7 / S}" flood-opacity="${T.cursorShadow}"/></filter>
  <clipPath id="wc"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/></clipPath>
</defs>
<rect x="100" y="100" width="824" height="824" rx="186" fill="url(#tile)" filter="url(#drop)"/>
<rect x="100" y="100" width="824" height="824" rx="186" fill="url(#glow)"/>
<rect x="102" y="102" width="820" height="820" rx="184" fill="none" stroke="url(#rim)" stroke-width="4"/>
<rect x="${x - 3}" y="${y - 3}" width="${w + 6}" height="${h + 6}" rx="${r + 3}" fill="none" stroke="url(#lip)" stroke-width="6"/>
<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="url(#well)"/>
<g clip-path="url(#wc)">${inner}</g>
<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="#000" filter="url(#inset)"/>
</svg>`
}

const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 1024, height: 1024 } })
const render = async (svg, path, size) => {
  await p.setViewportSize({ width: size, height: size })
  await p.setContent(`<html><body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${size}" height="${size}"></body></html>`)
  await p.waitForTimeout(100)
  await p.screenshot({ path, omitBackground: true })
}
// Preview mode: node icon/make-icon.mjs --preview <layout> <dir>  → only <dir>/slate-<layout>-<mode>.{svg,png}
const preview = process.argv.indexOf('--preview')
if (preview >= 0) {
  const [layout, out] = process.argv.slice(preview + 1)
  for (const mode of Object.keys(THEMES)) {
    const svg = iconSvg(THEMES[mode], LAYOUTS[layout])
    writeFileSync(join(out, `slate-${layout}-${mode}.svg`), svg)
    await render(svg, join(out, `slate-${layout}-${mode}.png`), 1024)
  }
  await b.close()
  process.exit(0)
}

for (const mode of Object.keys(THEMES)) {
  const svg = iconSvg(THEMES[mode])
  writeFileSync(join(DIR, `slate-${mode}.svg`), svg)
  await render(svg, join(DIR, `slate-${mode}.png`), 1024)
}

// macOS .icns from the light frost icon, rendered per size from the vector (not downscaled);
// 16 and 32 px (and 16@2x) use the simplified small variant.
const APP = THEMES.light
const full = iconSvg(APP)
const small = iconSvg(APP, LAYOUTS.glass, { small: true })
const set = join(DIR, 'Slate.iconset')
rmSync(set, { recursive: true, force: true }); mkdirSync(set)
for (const s of [16, 32, 128, 256, 512]) {
  await render(s <= 32 ? small : full, join(set, `icon_${s}x${s}.png`), s)
  await render(s <= 16 ? small : full, join(set, `icon_${s}x${s}@2x.png`), s * 2)
}
execFileSync('iconutil', ['-c', 'icns', '-o', join(DIR, 'Slate.icns'), set])
rmSync(set, { recursive: true, force: true })

// Favicons and the in-app logo (board menu, /favicon.svg): cropped to the tile, without the drop
// shadow (it would show as a dark fringe at tab size); tab sizes use the small variant.
mkdirSync(PUBLIC, { recursive: true })
const crop = (svg) => svg.replace('viewBox="0 0 1024 1024"', 'viewBox="98 98 828 828"').replace('width="1024" height="1024"', 'width="828" height="828"')
const tab = crop(iconSvg(APP, LAYOUTS.glass, { small: true, shadow: false }))
writeFileSync(join(PUBLIC, 'favicon.svg'), tab)
await render(tab, join(PUBLIC, 'favicon-32.png'), 32)
await render(crop(iconSvg(APP, LAYOUTS.glass, { shadow: false })), join(PUBLIC, 'apple-touch-icon.png'), 180)
await b.close()
