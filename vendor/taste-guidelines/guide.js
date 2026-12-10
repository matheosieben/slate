/*
 * Slate Taste 2 – Guidelines renderer. Draws every page of a taste guide from `window.TASTE_GUIDE`
 * (written by Slate into data.js next to this file). `index.html?page=05` draws one page at 1600 × 900,
 * `index.html` all of them below each other.
 *
 * Page frame (image area, band of title / three points / text, footer, right rail) adapted from
 * "Basic Brand Guidelines" by Reserve, Carlo Santi and Lauren Palma, licensed CC BY 4.0
 * (https://creativecommons.org/licenses/by/4.0/). Everything else © Slate.
 */
;(() => {
  const D = window.TASTE_GUIDE
  if (!D || !D.guide) { document.body.textContent = 'Keine Taste-Daten (data.js fehlt).'; return }
  const G = D.guide
  const svgs = D.svg || {}
  const own = D.html || {}
  const content = G.content || {}

  // ── Text ─────────────────────────────────────────────────────────────────
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  /** Escaped text; {{…}} marks a placeholder. */
  const t = (s) => esc(s).replace(/\{\{([^{}]+)\}\}/g, '<span class="ph" title="Platzhalter">$1</span>')
  const marked = new Set(Array.isArray(content.placeholder) ? content.placeholder : [])
  /** A content field, marked when taste.json lists it as placeholder. */
  const cv = (key, fallback = '') => {
    const value = key.split('.').reduce((obj, part) => obj == null ? undefined : obj[part], content)
    const text = value == null || value === '' ? fallback : String(value)
    if (!text) return ''
    const placeholder = content.placeholder === true || marked.has(key) || marked.has(key.split('.')[0]) || (!value && fallback)
    return placeholder && !/\{\{/.test(text) ? `<span class="ph" title="Platzhalter">${esc(text)}</span>` : t(text)
  }
  const plain = (s) => String(s ?? '').replace(/\{\{([^{}]+)\}\}/g, '$1')
  const name = plain(content.name) || 'Marke'
  const pageText = (id) => (G.pages && G.pages[id]) || {}

  // ── Colour ───────────────────────────────────────────────────────────────
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const hex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase()
  const mix = (a, b, amount) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * amount)) }
  const lum = (h) => { const [r, g, b] = rgb(h).map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
  const colors = G.dna.colors || []
  const byRole = (role) => colors.find((c) => c.role === role)?.hex
  const ground = byRole('ground') || '#F3EFE7'
  const ink = byRole('ink') || '#141210'
  const deep = byRole('deep') || (lum(ground) < lum(ink) ? ground : ink)
  const accent = byRole('accent') || ink
  const surface = byRole('surface') || mix(ground, ink, 0.06)
  const muted = (() => { const m = byRole('muted'); return m && ratio(m, ground) >= 4.5 ? m : mix(ink, ground, 0.38) })()
  /** The colour of the two (or white/black) that reads best on `bg`. */
  const on = (bg, prefer = [ground, ink], min = 4.5) => {
    const best = prefer.find((c) => ratio(c, bg) >= min)
    return best || [...prefer, '#FFFFFF', '#000000'].sort((a, b) => ratio(b, bg) - ratio(a, bg))[0]
  }
  const light = lum(ground) > lum(ink) ? ground : ink
  const onDeep = on(deep)
  const onAccent = on(accent, [ground, ink, deep], 3)
  const btnBg = ratio(accent, ground) >= 3 && accent !== ink ? accent : ink
  const rgbText = (h) => rgb(h).join(' ')
  const cmyk = (c) => {
    if (Array.isArray(c.cmyk)) return c.cmyk.join(', ')
    const [r, g, b] = rgb(c.hex).map((v) => v / 255)
    const k = 1 - Math.max(r, g, b)
    if (k >= 1) return '0, 0, 0, 100'
    return '≈ ' + [r, g, b].map((v) => Math.round(((1 - v - k) / (1 - k)) * 100)).concat(Math.round(k * 100)).join(', ')
  }
  const token = (c) => c.token || '--color-' + c.name.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const ROLE_NAMES = { ground: 'Grund', ink: 'Schrift', accent: 'Akzent', deep: 'Dunkel', surface: 'Fläche', muted: 'Gedämpft', support: 'Ergänzung' }

  // ── Type ─────────────────────────────────────────────────────────────────
  const FF = { serif: "'Geist Serif', Georgia, serif", sans: "'Geist', system-ui, sans-serif", mono: "'Geist Mono', ui-monospace, monospace" }
  const GEIST = { serif: 'Geist Serif', sans: 'Geist', mono: 'Geist Mono' }
  const roles = G.dna.type || []
  const role = (...names) => names.map((n) => roles.find((r) => r.role === n)).find(Boolean)
  const display = role('display', 'h1') || roles.find((r) => r.family === 'serif') || roles[0] || { role: 'display', family: 'serif', weight: 400, size: 72, line: 1, tracking: -0.02 }
  const head = role('h1', 'headline', 'heading', 'h2') || display
  const body = role('body', 'text', 'paragraph') || roles.find((r) => r.family === 'sans') || { role: 'body', family: 'sans', weight: 400, size: 16, line: 1.5, tracking: 0 }
  const label = role('label', 'caption', 'overline', 'eyebrow') || roles.find((r) => r.family === 'mono') || { role: 'label', family: 'mono', weight: 500, size: 12, line: 1.4, tracking: 0.06, case: 'upper' }
  const typeStyle = (r, size, line) => `font-family:${FF[r.family]};font-weight:${r.weight};letter-spacing:${r.tracking}em;${r.case === 'upper' ? 'text-transform:uppercase;' : ''}font-size:${size}px;line-height:${line ?? r.line}`
  const ROLE_LABELS = { display: 'Display', h1: 'Überschrift 1', h2: 'Überschrift 2', h3: 'Überschrift 3', headline: 'Überschrift', body: 'Fließtext', caption: 'Bildunterschrift', label: 'Label', quote: 'Zitat', lead: 'Vorspann' }
  const roleName = (r) => r.name || ROLE_LABELS[r.role] || r.role

  const root = document.documentElement.style
  const vars = {
    '--ground': ground, '--ink': ink, '--deep': deep, '--accent': accent, '--surface': surface, '--muted': muted,
    '--line': mix(ground, ink, 0.2), '--on-deep': onDeep, '--on-accent': onAccent, '--photo-ink': light,
    '--line-deep': mix(deep, onDeep, 0.25), '--muted-deep': mix(onDeep, deep, 0.35),
    '--btn-bg': btnBg, '--btn-ink': on(btnBg), '--btn-hover': mix(btnBg, on(btnBg), 0.14), '--btn-press': mix(btnBg, '#000000', 0.22),
    '--focus': accent === btnBg ? ink : accent,
    '--r-control': (G.primitives?.radius.control ?? 0) + 'px', '--r-card': (G.primitives?.radius.card ?? 0) + 'px', '--r-pill': (G.primitives?.radius.pill ?? 999) + 'px',
  }
  for (const [key, r] of Object.entries({ display, head, body, label })) {
    vars[`--${key}-ff`] = FF[r.family]
    vars[`--${key}-fw`] = String(r.weight)
    vars[`--${key}-ls`] = (key === 'label' && r.case === 'upper' ? Math.max(r.tracking, 0.06) : key === 'label' ? Math.max(r.tracking, 0.01) : r.tracking) + 'em'
    vars[`--${key}-tt`] = r.case === 'upper' ? 'uppercase' : 'none'
  }
  for (const [key, value] of Object.entries(vars)) root.setProperty(key, value)

  // ── Marks ────────────────────────────────────────────────────────────────
  const markPath = { wordmark: G.marks.wordmark, monogram: G.marks.monogram, symbol: G.marks.symbol,
    horizontal: G.marks.lockups?.horizontal, stacked: G.marks.lockups?.stacked, seal: G.marks.lockups?.seal }
  const svgOf = (kind) => markPath[kind] && svgs[markPath[kind]]
  const has = (kind) => Boolean(svgOf(kind))
  /** Width : height of a mark from its viewBox (1 when unknown). */
  const aspect = (kind) => {
    const box = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(svgOf(kind) || '')
    return box && +box[2] ? +box[1] / +box[2] : 1
  }
  const box = (svg, h, w, kind = '') => `<span class="mk"${kind ? ` data-mark="${kind}"` : ''} style="height:${h}px;${w ? `max-width:${w}px;` : ''}">${svg}</span>`
  const initials = plain(content.initials) || name.split(/\s+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase()

  /** One mark at height `h` (max width `w`), drawn in currentColor. Missing marks become marked placeholders. */
  function mark(kind, h, w) {
    const svg = svgOf(kind)
    if (svg) return box(svg, h, w, kind)
    if (kind === 'wordmark') {
      const size = Math.round(h * 0.78)
      return `<span class="mk ph-box" style="height:${h}px;${w ? `max-width:${w}px;` : ''}"><span class="mk-text" style="font-size:${size}px">${esc(name)}</span></span>`
    }
    if (kind === 'monogram') {
      const letters = [...initials]
      return `<span class="mk ph-box" style="height:${h}px;width:${Math.round(h * 0.78)}px"><span class="seal" style="width:100%;height:100%;border-width:${Math.max(1.5, h / 90)}px">` +
        `<span class="mk-text" style="font-size:${Math.round(h * 0.3)}px;line-height:.95;text-align:center;white-space:normal;width:60%">${letters.map(esc).join('<br>')}</span></span></span>`
    }
    if (kind === 'symbol') return `<span class="mk ph-box" style="height:${h}px;width:${h}px"><span class="sym-ph">${h > 60 ? 'Bildzeichen' : ''}</span></span>`
    if (kind === 'horizontal') {
      const gap = Math.round(h * 0.32)
      const sym = has('symbol') ? Math.round(h * aspect('symbol')) + gap : 0
      return `<span class="lk" style="gap:${gap}px;${w ? `max-width:${w}px;` : ''}">${sym ? mark('symbol', h) : ''}${mark('wordmark', Math.round(h * (sym ? 0.42 : 0.7)), w ? Math.max(40, w - sym) : undefined)}</span>`
    }
    if (kind === 'stacked') {
      return `<span class="lk stack" style="gap:${Math.round(h * 0.1)}px">${mark('symbol', Math.round(h * 0.62))}${mark('wordmark', Math.round(h * 0.2), w)}</span>`
    }
    if (kind === 'seal') {
      if (has('monogram')) return mark('monogram', h)
      return `<span class="seal" style="height:${h}px;width:${Math.round(h * 0.78)}px;border-width:${Math.max(1.5, h / 90)}px">${mark('symbol', Math.round(h * 0.55))}</span>`
    }
    return ''
  }
  const railMark = () => has('symbol') ? mark('symbol', 30) : has('monogram') ? mark('monogram', 30) : `<span class="label ink">${esc(initials)}</span>`

  // ── Images ───────────────────────────────────────────────────────────────
  const url = (src) => (D.urls && D.urls[src]) || src
  const img = (src, extra = '') => src ? `<img class="fill" src="${esc(url(src))}" alt="" ${extra}>` : '<div class="img-ph">Bild fehlt</div>'
  const kvs = (G.imagery?.generated || []).map((g) => g.src)
  const moodImage = G.mood?.image || kvs[0] || (G.imagery?.pins || [])[0]?.src

  // ── Frame ────────────────────────────────────────────────────────────────
  const page = (def, { stage = '', band = '', cls = 'split' } = {}) => `
    <section class="page ${cls}" data-page="${esc(def.id)}" data-key="${esc(def.key)}">
      <div class="stage">${stage}</div>
      ${band}
      <aside class="rail"><div class="sym">${railMark()}</div><div class="year">${G.year}</div></aside>
      ${foot(def)}
    </section>`
  const foot = (def) => `<footer class="foot"><div>${esc(name)} · Brand Guidelines</div>` +
    `<div><span>${esc(def.chapter)}</span><span class="credit">${esc(D.attribution || '')}</span></div><div>${esc(def.id)}</div></footer>`
  /** The band below the stage: title (+ lead) | three points | text. `fit` lets long texts shrink. */
  const band3 = (def, { lead, points = [], text } = {}) => {
    const own = pageText(def.id)
    const list = (own.bullets || points).filter(Boolean).slice(0, 5)
    return `<div class="band"><div data-fit><h2 class="title">${t(own.title || def.title)}</h2>${lead ? `<p class="lead">${lead}</p>` : ''}</div>` +
      `<div data-fit><ul class="points">${list.map((p) => `<li>${typeof p === 'string' ? t(p) : p}</li>`).join('')}</ul></div>` +
      `<div data-fit class="text">${paragraphs(own.text || text)}</div></div>`
  }
  const band2 = (def, { text, lead } = {}) => {
    const own = pageText(def.id)
    return `<div class="band two"><div data-fit><h2 class="title">${t(own.title || def.title)}</h2>${lead ? `<p class="lead">${lead}</p>` : ''}</div>` +
      `<div data-fit class="text">${paragraphs(own.text || text)}</div></div>`
  }
  const paragraphs = (text) => String(text || '').split(/\n{2,}|\n/).filter((p) => p.trim()).map((p) => `<p>${t(p)}</p>`).join('')
  const join = (items, last = ' und ') => items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + last + items.at(-1)
  const pct = (n) => Math.round(n * 100) + ' %'

  // ── Pages ────────────────────────────────────────────────────────────────
  const R = {}

  /** Compact 1-page Taste DNA sheet (`purpose: ["dna"]`, 1600 × 900) – fast, visual and immediately usable. */
  R.dna = (def) => {
    const refs = G.references.filter((r) => r.src).slice(0, 4)
    const refCols = refs.length <= 1 ? 1 : 2
    const refRows = refs.length > 2 ? 2 : 1
    const im = G.dna.imagery || { rules: [] }
    const imMeta = [
      im.light && ['Licht', im.light],
      im.grade && ['Farbwelt', im.grade],
      im.motion && ['Bewegung', im.motion],
      im.crop && ['Ausschnitt', im.crop],
      im.grain && ['Textur', im.grain],
    ].filter(Boolean)
    const totalShare = colors.reduce((sum, c) => sum + (typeof c.share === 'number' ? c.share : 0), 0)
    const barColors = colors.map((c) => ({
      ...c,
      flex: typeof c.share === 'number' && totalShare > 0 ? Math.max(0.04, c.share) : 1,
    }))
    const contrastRatio = ratio(ground, ink).toFixed(1).replace('.', ',')
    const stylePrompt = G.dna.prompt || [
      ...(im.rules || []),
      im.light && `Lighting: ${im.light}`,
      im.grade && `Color grade: ${im.grade}`,
      im.crop && `Framing: ${im.crop}`,
      im.grain && `Texture: ${im.grain}`,
    ].filter(Boolean).join('. ')
    const shownRoles = roles.slice(0, 4)
    const shownRules = [...(G.dna.rules || []), ...(G.dna.composition || [])].slice(0, 5)
    const markBits = [G.dna.mark?.construction, ...(G.dna.mark?.rules || []).slice(0, 3)].filter(Boolean)
    return `
    <section class="page dna-sheet" data-page="${esc(def.id)}" data-key="dna">
      <header class="dna-head">
        <div class="dna-head-title">
          <span class="label">Taste · Stil-DNA</span>
          <h1 style="${typeStyle(display, 42, 1.04)}">${t(G.title)}</h1>
        </div>
        ${G.dna.attitude.traits.length ? `<div class="dna-traits">${G.dna.attitude.traits.slice(0, 4).map((tr) => `<span class="dna-trait">${t(tr)}</span>`).join('')}</div>` : ''}
        <div class="dna-head-meta">
          <span class="label">Kontrast ${contrastRatio}:1</span>
          <span class="label">${G.year}</span>
        </div>
      </header>
      <div class="dna-grid">
        <div class="dna-col dna-col-left">
          <div class="dna-refs" style="grid-template-columns:repeat(${refCols},1fr);grid-template-rows:repeat(${refRows},1fr)">
            ${refs.map((r) => `<figure><img src="${esc(url(r.src))}" alt="">${r.note ? `<figcaption class="label">${esc(r.note)}</figcaption>` : ''}</figure>`).join('') || '<div class="img-ph">Referenzen</div>'}
          </div>
          <div class="dna-box dna-attitude" data-fit>
            <div class="label">Haltung &amp; Wirkung</div>
            <p class="dna-prose">${t(G.dna.attitude.text || 'Stil-Essenz noch offen.')}</p>
            ${G.dna.avoid ? `<div class="dna-avoid"><span class="label">Vermeiden</span><p>${t(G.dna.avoid)}</p></div>` : ''}
          </div>
        </div>
        <div class="dna-col dna-col-mid">
          <div class="dna-box dna-colors">
            <div class="dna-box-head"><span class="label">Farbpalette</span><span class="spec">${colors.length} Farben</span></div>
            ${barColors.length ? `<div class="dna-color-bar">${barColors.map((c) => `<i style="flex:${c.flex};background:${esc(c.hex)}"></i>`).join('')}</div>` : ''}
            <ul class="dna-swatch-list">
              ${colors.slice(0, 7).map((c) => `<li>
                <i class="dna-chip" style="background:${esc(c.hex)}"></i>
                <span class="dna-cname">${esc(c.name)}</span>
                <span class="dna-crole label">${esc(ROLE_NAMES[c.role] || c.role)}</span>
                <span class="dna-chex">${esc(c.hex)}${typeof c.share === 'number' ? ` · ${pct(c.share)}` : ''}</span>
              </li>`).join('') || '<li class="muted">Noch keine Farben</li>'}
            </ul>
          </div>
          <div class="dna-box dna-type" data-fit>
            <div class="dna-box-head"><span class="label">Typografie (Geist)</span><span class="spec">${shownRoles.length} Rollen</span></div>
            <ul class="dna-type-list">
              ${shownRoles.map((r) => {
                const previewSize = Math.min(34, Math.max(14, Math.round(r.size * 0.56)))
                return `<li>
                  <div class="dna-type-sample" style="${typeStyle(r, previewSize, 1.1)}">${t(r.sample || (r.role === 'display' ? G.title : roleName(r) + ' · Klarheit vor Komplexität'))}</div>
                  <div class="dna-type-meta spec">
                    <b>${esc(roleName(r))}</b> · ${esc(GEIST[r.family])} ${r.weight} · ${r.size}px${r.tracking ? ` · ${Math.round(r.tracking * 100)}%` : ''}${r.from ? ` · ← ${esc(r.from)}` : ''}
                  </div>
                </li>`
              }).join('') || '<li class="muted">Noch keine Typo-Rollen</li>'}
            </ul>
          </div>
        </div>
        <div class="dna-col dna-col-right">
          <div class="dna-box dna-imagery" data-fit>
            <div class="dna-box-head"><span class="label">Bildwelt &amp; Regeln</span></div>
            ${imMeta.length ? `<dl class="dna-meta-grid">${imMeta.map(([k, v]) => `<div><dt class="label">${esc(k)}</dt><dd>${t(v)}</dd></div>`).join('')}</dl>` : ''}
            ${im.rules?.length ? `<ul class="dna-bullets">${im.rules.slice(0, 5).map((rule) => `<li>${t(rule)}</li>`).join('')}</ul>` : ''}
            ${shownRules.length ? `<div class="dna-sub"><span class="label">Komposition &amp; Prinzipien</span><ul class="dna-bullets">${shownRules.slice(0, 4).map((rule) => `<li>${t(rule)}</li>`).join('')}</ul></div>` : ''}
            ${markBits.length ? `<div class="dna-sub"><span class="label">Zeichen &amp; Bauweise</span><p class="dna-small">${t(markBits.join(' · '))}</p></div>` : ''}
          </div>
          <div class="dna-box dna-prompt-box" data-fit>
            <div class="dna-box-head"><span class="label">Stil-Prompt (für Bildgenerierung)</span><span class="spec">taste kit → Preset</span></div>
            <p class="dna-prompt-text">${t(stylePrompt || 'Noch kein Stil-Prompt formuliert.')}</p>
          </div>
        </div>
      </div>
      <footer class="dna-foot">
        <div>Taste · ${esc(G.title)}</div>
        <div>Stil-DNA · Palette, Typo &amp; Preset per „taste kit“ übernehmbar</div>
        <div>${esc(D.slug || '')}</div>
      </footer>
    </section>`
  }

  R.cover = (def) => `
    <section class="page cover" data-page="${esc(def.id)}" data-key="cover">
      <div class="top">${has('symbol') ? mark('symbol', 46) : ''}<span class="label" style="color:var(--on-deep)">Brand Guidelines · ${G.year}</span></div>
      <div class="big">${mark('wordmark', 150, 1300)}<div class="sub">Brand Guidelines</div></div>
      <footer class="foot"><div>${esc(name)}</div><div><span>${G.year}</span><span class="credit" style="color:var(--on-deep)">${esc(D.attribution || '')}</span></div></footer>
    </section>`

  R.attitude = (def) => page(def, {
    stage: `<div class="cells" style="place-items:center"><div>${mark('horizontal', 120, 1100)}</div></div>`,
    band: band3(def, { lead: cv('tagline') || cv('claims.0'), points: G.dna.attitude.traits, text: G.dna.attitude.text }),
  })

  R.transfer = (def) => {
    const refs = G.references.filter((r) => r.src).slice(0, 6)
    const cols = refs.length > 4 ? 3 : refs.length > 1 ? 2 : 1
    const rows = Math.max(1, Math.ceil(refs.length / cols))
    const dna = [
      ['Haltung', G.dna.attitude.traits.join(' · ')],
      ['Bildsprache', G.dna.imagery.rules[0]],
      ['Zeichen', G.dna.mark.construction],
      ['Schrift', roles.filter((r) => r.from).slice(0, 2).map((r) => `${r.from} → ${GEIST[r.family]}`).join(' · ') || roles.map((r) => GEIST[r.family]).filter((v, i, a) => a.indexOf(v) === i).join(' · ')],
      ['Farbe', colors.map((c) => c.name).join(' · ')],
      ['Komposition', G.dna.composition[0]],
    ].filter(([, v]) => v)
    const stage = `
      <div style="position:absolute;left:0;top:0;width:640px;height:650px">
        <div class="thumbs" style="grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr)">
          ${refs.map((r) => `<div>${img(r.src)}<span class="tag label ink">${esc(r.id)}${r.note ? ' · ' + esc(r.note) : ''}</span></div>`).join('') || '<div><div class="img-ph">Referenzen fehlen</div></div>'}
        </div>
      </div>
      <div data-fit style="position:absolute;left:640px;top:0;width:447px;height:650px;padding:26px 23px;border-left:1px solid var(--line)">
        <div class="label" style="margin-bottom:16px">DNA der Referenz</div>
        <dl class="dna">${dna.map(([k, v]) => `<dt class="label">${esc(k)}</dt><dd>${t(v)}</dd>`).join('')}</dl>
      </div>
      <div data-fit style="position:absolute;left:1087px;top:0;width:446px;height:650px;padding:26px 23px;border-left:1px solid var(--line)">
        <div class="label" style="margin-bottom:16px">Referenz → ${esc(name)}</div>
        <table class="xfer">${G.transfer.map((x) => `<tr><td class="from">${t(x.from)}</td><td class="arrow">→</td><td>${t(x.to)}${x.note ? `<div class="spec">${t(x.note)}</div>` : ''}</td></tr>`).join('')}</table>
      </div>`
    const kept = G.dna.composition.slice(0, 2).concat(G.dna.imagery.rules.slice(0, 1))
    return page(def, {
      stage,
      band: band3(def, {
        lead: 'Bauweise übernommen, Inhalt ersetzt.',
        points: (G.dna.rules.length ? G.dna.rules : kept).slice(0, 3),
        text: `Übernommen: ${join(kept.map((k) => plain(k).replace(/[.!]\s*$/, ''))) || '–'}. Ersetzt: ${join(G.transfer.map((x) => `${plain(x.from)} durch ${plain(x.to)}`)) || '–'}.`,
      }),
    })
  }

  R.mood = (def) => {
    if (own[def.id]) return page(def, { cls: 'full', stage: `<div class="own" data-own="${esc(def.id)}"></div>` })
    const caps = G.mood.captions || {}
    const cap = (key, fallback) => caps[key] ? t(caps[key]) : fallback ? `<span class="ph">${esc(fallback)}</span>` : ''
    const dim = `<div class="dim" style="background:${deep};opacity:${G.mood.dim}"></div>`
    let overlay
    if (G.mood.layout === 'seal') {
      overlay = `<div class="pair">${has('seal') ? mark('seal', 230) : mark('monogram', 230)}${has('seal') ? '' : `<span class="seal" style="height:230px;width:180px;border-width:2.5px">${mark('symbol', 130)}</span>`}</div>`
    } else if (G.mood.layout === 'corner') {
      overlay = `<div class="corner">${mark('horizontal', 70, 760)}</div><div class="topcap cap">${cap('top', plain(content.offer))}</div>`
    } else {
      overlay = `<div class="center" style="width:960px">${mark('wordmark', 128, 960)}
        <div class="row3"><div class="cap">${cap('left', plain(content.offer))}</div><div>${mark('symbol', 74)}</div><div class="cap">${cap('right', plain(content.role || content.audience || ''))}</div></div></div>
        <div class="bottom cap">${cap('bottom', name + ' ©')}</div>`
    }
    return page(def, { cls: 'full', stage: `${img(moodImage)}${dim}<div class="mood">${overlay}</div>` })
  }

  R.marks = (def) => {
    const cell = (labelText, inner, style = '') => `<div class="cell" style="${style}"><span class="label">${labelText}</span>${inner}</div>`
    const stage = `<div class="cells" style="grid-template-columns:640px 298px 1fr;grid-template-rows:400px 1fr">
      ${cell('Wortmarke', mark('wordmark', 84, 520), 'border-left:0;border-top:0')}
      ${cell('Monogramm', mark('monogram', 170), 'border-top:0')}
      ${cell('Bildzeichen', mark('symbol', 200, 420), 'border-top:0')}
      ${cell('Lockup · quer', mark('horizontal', 64, 540), 'border-left:0')}
      ${cell('Lockup · gestapelt', mark('stacked', 172, 250))}
      ${cell('Siegel', mark('seal', 176))}
    </div>`
    return page(def, { stage, band: band3(def, { lead: G.marks.chosen ? t(G.marks.chosen) : '', points: G.dna.mark.rules.slice(0, 4), text: G.dna.mark.construction }) })
  }

  R['logo-sizes'] = (def) => {
    const sizes = [72, 60, 48, 36, 24]
    const min = G.marks.minPx || 24
    const clear = 64
    const stage = `
      <div class="cell nb nt" style="position:absolute;left:0;top:0;width:640px;height:650px">
        <span class="label">Schutzraum</span>
        <div style="position:relative;padding:${clear}px;outline:1px dashed var(--muted);outline-offset:0">
          <div style="position:absolute;inset:${clear}px;outline:1px solid var(--line)"></div>
          ${mark('horizontal', 72, 380)}
          <span class="label" style="position:absolute;left:8px;top:${clear / 2 - 7}px">x</span>
          <span class="label" style="position:absolute;right:8px;bottom:${clear / 2 - 7}px">x</span>
        </div>
        <p class="note">x = halbe Höhe des Lockups. In diesem Raum steht nichts anderes.</p>
      </div>
      <div class="rows" style="left:640px;grid-template-rows:repeat(${sizes.length},1fr);border-left:1px solid var(--line)">
        ${sizes.map((s) => `<div class="row" style="grid-template-columns:110px 1fr"><div class="label" style="padding:20px 0 0 20px">${s} px${s === min ? ' · min.' : ''}</div>` +
          `<div style="display:flex;align-items:center;padding-left:30px;border-left:1px solid var(--line)">${mark('horizontal', s, 760)}</div></div>`).join('')}
      </div>`
    return page(def, {
      stage,
      band: band3(def, {
        points: [`Mindestgröße digital: ${min} px Höhe`, `Druck: ${G.marks.minMm || 12} mm Höhe`, 'Schutzraum: x = halbe Lockup-Höhe'],
        text: `Das Lockup steht immer als Ganzes, proportional skaliert. Unter ${min} px nur noch das Bildzeichen oder das Monogramm verwenden.`,
      }),
    })
  }

  R['color-versions'] = (def) => {
    const cell = (bg, fg, inner, style = '') => `<div class="cell" style="background:${bg};color:${fg};border-top:0;${style}">${inner}</div>`
    const stage = `<div class="cells" style="grid-template-columns:640px 298px 298px 1fr">
      <div class="cell nb nt" style="color:${light}">${img(moodImage)}<div class="dim" style="background:${deep};opacity:${Math.max(0.2, G.mood.dim)}"></div><div style="position:relative">${mark('stacked', 190, 320)}</div></div>
      ${cell(ground, ink, mark('stacked', 160, 230))}
      ${cell(deep, onDeep, mark('stacked', 160, 230))}
      ${cell(accent, onAccent, mark('stacked', 160, 230))}
    </div>`
    const swatch = (label, fg, bg) => `<div data-fit><b class="label ink">${label}</b><p class="spec" style="margin-top:8px">${fg} auf ${bg}<br>Kontrast ${ratio(fg, bg).toFixed(1).replace('.', ',')} : 1</p></div>`
    const own = pageText(def.id)
    return page(def, {
      stage,
      band: `<div class="band four"><div data-fit><h2 class="title">${t(own.title || def.title)}</h2><div class="text" style="margin-top:12px">${paragraphs(own.text ||
        'Das Zeichen steht immer in einer Farbe. Auf Fotos nur auf ruhigen, dunklen Stellen in der hellen Version – wie im Stimmungsbild.')}</div></div>` +
        swatch('Hell', ink, ground) + swatch('Dunkel', onDeep, deep) + swatch('Markenfarbe', onAccent, accent) + '</div>',
    })
  }

  R.palette = (def) => {
    const list = colors.slice(0, 6)
    const cols = `repeat(${Math.max(1, list.length)},1fr)`
    const stage = `
      <div style="position:absolute;left:640px;top:0;right:0;height:440px;display:grid;grid-template-columns:${cols}">
        ${list.map((c) => `<div class="swatch${c.hex === ground ? ' same' : ''}" style="background:${c.hex}"></div>`).join('')}
      </div>
      <div style="position:absolute;left:0;right:0;top:440px;height:210px;border-top:1px solid var(--line)"></div>
      <div style="position:absolute;left:640px;top:440px;right:0;height:210px;display:grid;grid-template-columns:${cols}">
        ${list.map((c) => `<div class="info" data-fit><b>${esc(c.name)}</b>HEX: ${c.hex}<br>RGB: ${rgbText(c.hex)}<br>CMYK: ${cmyk(c)}<br>${esc(token(c))}<br>${esc(ROLE_NAMES[c.role] || c.role)}${c.note ? ' · ' + t(c.note) : ''}</div>`).join('')}
      </div>`
    const roleText = list.map((c) => `${plain(c.name)} ${({ ground: 'trägt die Fläche', ink: 'trägt die Schrift', accent: 'setzt den Akzent', deep: 'gibt Tiefe', surface: 'gliedert Flächen', muted: 'nimmt zurück', support: 'ergänzt' })[c.role] || 'ergänzt'}`)
    return page(def, { stage, band: band2(def, { text: join(roleText) + '.' }) })
  }

  R['color-shares'] = (def) => {
    const list = colors.filter((c) => c.share).sort((a, b) => b.share - a.share)
    const total = list.reduce((s, c) => s + c.share, 0) || 1
    const cols = list.map((c) => `minmax(78px, ${(c.share / total) * 100}fr)`).join(' ') || '1fr'
    const stage = `
      <div style="position:absolute;left:640px;top:0;right:0;height:440px;display:grid;grid-template-columns:${cols}">
        ${list.map((c) => `<div class="swatch${c.hex === ground ? ' same' : ''}" style="background:${c.hex}"><span class="share" style="color:${on(c.hex)}">${pct(c.share)}</span></div>`).join('') || '<div class="img-ph">share je Farbe fehlt</div>'}
      </div>
      <div style="position:absolute;left:0;right:0;top:440px;height:210px;border-top:1px solid var(--line)"></div>
      <div style="position:absolute;left:640px;top:440px;right:0;height:210px;display:grid;grid-template-columns:${cols}">
        ${list.map((c) => `<div class="info"><b>${esc(c.name)}</b>${c.hex}</div>`).join('')}
      </div>`
    return page(def, { stage, band: band2(def, { text: list.length ? `Ausgangspunkt: ${join(list.map((c) => `${pct(c.share)} ${plain(c.name)}`))}. Die Anteile führen eine typische Anwendung, keine feste Formel; Fotos stehen außerhalb dieser Rechnung.` : '' }) })
  }

  R.type = (def) => {
    const families = [...new Set(roles.map((r) => r.family))]
    const panel = families.map((f) => {
      const used = roles.filter((r) => r.family === f)
      const weights = [...new Set(used.map((r) => r.weight))].sort()
      return `<div style="padding:26px 0;border-top:1px solid var(--line-deep)"><div style="font-family:${FF[f]};font-weight:${used[0].weight};font-size:44px;line-height:1.05">${GEIST[f]}</div>` +
        `<div class="spec" style="margin-top:10px;color:var(--muted-deep)">${weights.join(' · ')} · ${esc(used.map(roleName).join(', '))}</div></div>`
    }).join('')
    const stage = `
      <div style="position:absolute;left:67px;top:0;width:820px;height:650px;display:flex;flex-direction:column;justify-content:center">
        <div style="${typeStyle(display, 150, 1)}">${GEIST[display.family]}</div>
        <div style="${typeStyle({ ...display, case: 'none' }, 30, 1.3)};margin-top:30px;color:var(--muted)">Aa Bb Cc Dd Ee Ff Gg Hh Ii Jj Kk Ll Mm<br>Nn Oo Pp Qq Rr Ss Tt Uu Vv Ww Xx Yy Zz<br>0123456789 · Ä Ö Ü ß · &amp; ?!</div>
      </div>
      <div data-fit style="position:absolute;left:938px;top:0;width:595px;height:650px;background:var(--deep);color:var(--on-deep);padding:40px 60px;display:flex;flex-direction:column;justify-content:center">${panel}</div>`
    const maps = roles.filter((r) => r.from).map((r) => `${r.from} → ${GEIST[r.family]} ${r.weight}${r.case === 'upper' ? ', Versalien' : ''}`)
    return page(def, {
      stage,
      band: band3(def, {
        points: maps.length ? maps.slice(0, 4) : families.map((f) => GEIST[f]),
        text: roles.filter((r) => r.use).map((r) => `${roleName(r)}: ${r.use}`).join(' · ') ||
          `Nur Geist, Geist Serif und Geist Mono. Den Charakter der Referenz bilden Schnitt, Größe, Laufweite und Versalien nach.`,
      }),
    })
  }

  R['type-scale'] = (def) => {
    const list = roles.slice(0, 7)
    const rowH = 650 / Math.max(1, list.length)
    const sample = (r) => r.sample || ({ display: plain(content.claims?.[0]) || name, h1: plain(content.tagline) || 'Klarheit vor Komplexität.', h2: 'Was KI in Ihrem Unternehmen verändert',
      h3: 'Drei Fragen vor dem ersten Projekt', body: 'Wir übersetzen künstliche Intelligenz in Entscheidungen, die Führungskräfte heute treffen können.',
      caption: `${name} · ${plain(content.offer) || 'Beratung'}`, label: plain(content.offer) || 'KI-Beratung' })[r.role] || name
    const stage = `<div class="rows" style="grid-template-rows:repeat(${list.length},1fr)">
      ${list.map((r) => {
        const size = Math.min(r.size, Math.floor(rowH * 0.72 / Math.max(1, r.line)))
        return `<div class="row" style="grid-template-columns:350px 1fr"><div style="padding:0 0 0 67px;display:flex;flex-direction:column;justify-content:center">` +
          `<div style="font-weight:500">${esc(roleName(r))}</div><div class="spec">${GEIST[r.family]} · ${r.weight} · ${r.size} px · ${+(r.size / 16).toFixed(3)} rem${r.tracking ? ' · ' + (r.tracking > 0 ? '+' : '') + Math.round(r.tracking * 1000) / 10 + ' %' : ''}${r.case === 'upper' ? ' · Versalien' : ''}${size < r.size ? ' · hier verkleinert' : ''}</div></div>` +
          `<div data-fitw style="display:flex;align-items:center;padding:0 23px;border-left:1px solid var(--line);white-space:nowrap;overflow:hidden"><span style="${typeStyle(r, size)}">${t(sample(r))}</span></div></div>`
      }).join('')}
    </div>`
    const sizes = [...new Set(list.map((r) => r.size))].sort((a, b) => b - a)
    const weights = [...new Set(list.map((r) => r.weight))].sort()
    return page(def, {
      stage,
      band: band3(def, {
        points: [`Basis ${body.size} px`, `Stufen ${sizes.join(' / ')}`, `Schnitte ${weights.join(' / ')}`],
        text: `Überschriften in ${GEIST[head.family]} ${head.weight}, Fließtext in ${GEIST[body.family]} ${body.weight} bei ${body.size}/${Math.round(body.size * body.line)} px, Labels in ${GEIST[label.family]}${label.case === 'upper' ? ' in Versalien mit offener Laufweite' : ''}. Längere Texte linksbündig.`,
      }),
    })
  }

  R['imagery-rules'] = (def) => {
    const pins = (G.imagery?.pins || []).slice(0, 8)
    const stage = `
      <div data-fit style="position:absolute;left:0;top:0;width:640px;height:650px;padding:30px 40px 24px 67px">
        <ol class="rules-list">${G.dna.imagery.rules.slice(0, 6).map((r, i) => `<li><span class="label">${String(i + 1).padStart(2, '0')}</span><span>${t(r)}</span></li>`).join('')}</ol>
      </div>
      <div class="pins" style="left:640px">
        ${Array.from({ length: 8 }, (_, i) => pins[i] ? `<figure><div>${img(pins[i].src)}</div><figcaption>${t(pins[i].why || pins[i].note || '')}</figcaption></figure>`
          : '<figure><div><div class="img-ph">Pin</div></div><figcaption></figcaption></figure>').join('')}
      </div>`
    const im = G.dna.imagery
    return page(def, {
      stage,
      band: band3(def, {
        points: [im.light && `Licht: ${im.light}`, im.grade && `Farbe: ${im.grade}`, im.motion && `Bewegung: ${im.motion}`, im.crop && `Ausschnitt: ${im.crop}`, im.grain && `Korn: ${im.grain}`].filter(Boolean).slice(0, 3),
        text: `Auswahl aus der Pinterest-Bibliothek, passend zur DNA. Bilder tragen nie Text oder Logos – Zeichen und Schrift liegen als eigene Ebene darüber.`,
      }),
    })
  }

  R['key-visuals'] = (def) => {
    const list = (G.imagery?.generated || []).slice(0, 4)
    const stage = `<div class="kv" style="grid-template-columns:repeat(${Math.max(1, list.length)},1fr)">
      ${list.map((g, i) => `<div>${img(g.src)}<span class="tag label">KV ${String(i + 1).padStart(2, '0')}</span></div>`).join('') || '<div><div class="img-ph">Key Visuals fehlen</div></div>'}
    </div>`
    return page(def, {
      stage,
      band: band3(def, {
        points: ['Ohne Text und Logos im Bild', 'Platz für das Lockup nach der Komposition', 'Motiv: ' + (G.motif || '–')],
        text: list[0]?.prompt ? `Prompt KV 01: ${list[0].prompt}` : 'Generiert über Generieren-Karten in der Werkstatt; Referenzen: Bilder der Referenz für den Stil und Pins für die Stimmung.',
      }),
    })
  }

  const element = (e, i) => {
    if (e.kind === 'svg' && e.svg && svgs[e.svg]) return box(svgs[e.svg], 220, 400)
    if (e.kind === 'oval') return `<span class="seal" style="height:220px;width:172px;border-width:1.5px">${has('symbol') ? mark('symbol', 120) : `<span class="mk-text" style="font-size:44px">${esc(initials)}</span>`}</span>`
    if (e.kind === 'seal') {
      const ring = `${name} · ${plain(content.offer) || 'Brand'} · ${G.year} · `.toUpperCase()
      return `<svg width="230" height="230" viewBox="0 0 230 230" style="color:var(--ink)"><defs><path id="ring${i}" d="M115,115 m-88,0 a88,88 0 1,1 176,0 a88,88 0 1,1 -176,0"/></defs>` +
        `<circle cx="115" cy="115" r="112" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="115" cy="115" r="72" fill="none" stroke="currentColor" stroke-width=".8"/>` +
        `<text style="font-family:${FF[label.family]};font-size:13px;letter-spacing:.18em;font-weight:500" fill="currentColor"><textPath href="#ring${i}">${esc(ring)}</textPath></text>` +
        `<foreignObject x="70" y="70" width="90" height="90"><div xmlns="http://www.w3.org/1999/xhtml" style="width:90px;height:90px;display:flex;align-items:center;justify-content:center;color:var(--ink)">${has('symbol') ? mark('symbol', 70) : `<span class="mk-text" style="font-size:30px">${esc(initials)}</span>`}</div></foreignObject></svg>`
    }
    if (e.kind === 'pattern') {
      const cell = has('symbol') ? mark('symbol', 34) : `<span class="mk-text" style="font-size:22px">${esc(initials)}</span>`
      return `<div style="display:grid;grid-template-columns:repeat(6,56px);grid-auto-rows:56px;place-items:center;opacity:.85">${Array.from({ length: 24 }, (_, n) => `<div style="opacity:${n % 2 ? 0.35 : 1}">${cell}</div>`).join('')}</div>`
    }
    if (e.kind === 'frame') {
      const c = (pos) => `<i style="position:absolute;${pos};width:26px;height:26px;border-color:currentColor;border-style:solid;border-width:0"></i>`
      return `<div style="position:relative;width:300px;height:190px;display:flex;align-items:center;justify-content:center">` +
        c('left:0;top:0;border-left-width:1.5px;border-top-width:1.5px') + c('right:0;top:0;border-right-width:1.5px;border-top-width:1.5px') +
        c('left:0;bottom:0;border-left-width:1.5px;border-bottom-width:1.5px') + c('right:0;bottom:0;border-right-width:1.5px;border-bottom-width:1.5px') +
        `<span class="cap label ink" style="font-size:13px">${esc(plain(content.offer) || name)}</span></div>`
    }
    return `<div style="width:340px;display:grid;gap:22px">
      <div style="border-top:1px solid currentColor"></div>
      <div style="display:flex;align-items:center;gap:14px"><div style="flex:1;border-top:1px solid currentColor"></div><span class="label ink">${esc(initials)}</span><div style="flex:1;border-top:1px solid currentColor"></div></div>
      <div style="border-top:3px double currentColor"></div>
      <div style="display:flex;justify-content:space-between" class="label ink"><span>${esc(plain(content.offer) || 'Beratung')}</span><span>${G.year}</span></div></div>`
  }

  R.elements = (def) => {
    const list = G.dna.elements.slice(0, 4)
    const stage = own[def.id] ? `<div class="own" data-own="${esc(def.id)}"></div>` : `<div class="cells" style="grid-template-columns:repeat(${Math.max(1, list.length)},1fr)">
      ${list.map((e, i) => `<div class="cell nt" style="${i ? '' : 'border-left:0'}"><span class="label">${esc(e.name)}</span>${element(e, i)}${e.note ? `<p class="note">${t(e.note)}</p>` : ''}</div>`).join('') || '<div class="img-ph">dna.elements fehlen</div>'}
    </div>`
    return page(def, { stage, band: band3(def, { points: list.map((e) => e.name).slice(0, 4), text: G.dna.composition.slice(0, 3).join(' ') }) })
  }

  const contactLines = () => {
    const c = content.contact || {}
    return [['web', c.web, 'marke.de'], ['email', c.email, 'hallo@marke.de'], ['phone', c.phone, '+49 000 000000'], ['city', c.city, 'Ort']]
      .map(([key, value, fallback]) => value ? cv('contact.' + key) : `<span class="ph">${esc(fallback)}</span>`)
  }

  R['applications-1'] = (def) => {
    const stage = own[def.id] ? `<div class="own" data-own="${esc(def.id)}"></div>` : `
      <div class="desk"></div>
      <div class="sheet" style="left:110px;top:40px;width:404px;height:571px;padding:34px 36px;font-size:7.4px;line-height:11px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start">${mark('horizontal', 26, 220)}<div class="label" style="font-size:6.5px;line-height:9px;text-align:right">${contactLines().join('<br>')}</div></div>
        <div style="margin-top:74px;font-size:6.5px" class="muted">${esc(name)} · ${cv('offer', 'KI-Beratung')}</div>
        <div style="margin-top:5px">${t('Frau Dr. {{Name}}')}<br>${t('{{Unternehmen}}')}<br>${t('{{Straße}}')}</div>
        <div style="margin-top:34px;font-weight:600;font-size:8.5px">${cv('tagline', 'Ihr erstes KI-Projekt – ein Vorschlag')}</div>
        <div style="margin-top:12px" class="text">${t('Sehr geehrte Frau Dr. {{Name}},')}<br><br>vielen Dank für das offene Gespräch. Wie besprochen schlage ich drei Schritte vor: eine Bestandsaufnahme, ein Pilot mit klar messbarem Ziel und eine Entscheidung auf Basis echter Ergebnisse.<br><br>${cv('claims.0', 'Klarheit vor Komplexität.')}<br><br>Mit freundlichen Grüßen<br>${esc(name)}</div>
        <div style="position:absolute;left:36px;right:36px;bottom:26px;border-top:1px solid var(--line);padding-top:8px;display:flex;justify-content:space-between;font-size:6px" class="muted"><span>${esc(name)}</span><span>${cv('contact.web', 'marke.de')}</span></div>
      </div>
      <div class="sheet deep" style="left:640px;top:70px;width:357px;height:231px;display:flex;align-items:center;justify-content:center">${mark('horizontal', 40, 280)}</div>
      <div class="sheet" style="left:640px;top:340px;width:357px;height:231px;padding:28px 30px">
        <div style="font-family:var(--head-ff);font-weight:var(--head-fw);letter-spacing:var(--head-ls);font-size:20px">${esc(name)}</div>
        <div class="muted" style="margin-top:4px;font-size:11px">${cv('role', 'KI-Beratung für Führungskräfte')}</div>
        <div class="label" style="position:absolute;left:30px;bottom:26px;font-size:9.5px;line-height:14px">${contactLines().join('<br>')}</div>
        <div style="position:absolute;right:26px;bottom:24px;color:var(--ink)">${has('symbol') ? mark('symbol', 36) : mark('monogram', 40)}</div>
      </div>
      <div style="position:absolute;left:1060px;top:70px;width:400px" class="spec">Visitenkarte 85 × 55 mm<br>Vorderseite: Lockup auf Dunkel<br>Rückseite: Name, Rolle, Kontakt<br><br>Briefkopf A4<br>Lockup oben links, Kontakt rechts, Text in ${GEIST[body.family]} ${body.weight}</div>`
    return page(def, { stage, band: band3(def, { points: ['Visitenkarte', 'Briefkopf', 'Platzhalter gepunktet unterstrichen'], text: 'Druck auf ungestrichenem Papier; das Zeichen einfarbig. Kontaktangaben aus dem Notizblock „Marke · Inhalt“.' }) })
  }

  R['applications-2'] = (def) => {
    const kv = kvs[0] || moodImage
    const kv2 = kvs[1] || kv
    const stage = own[def.id] ? `<div class="own" data-own="${esc(def.id)}"></div>` : `
      <div class="desk"></div>
      <div class="sheet deep" style="left:90px;top:55px;width:540px;height:540px;color:${light}">
        ${img(kv)}<div class="dim" style="background:${deep};opacity:${Math.max(0.3, G.mood.dim)}"></div>
        <div style="position:absolute;left:40px;top:38px;color:inherit" class="label">${cv('offer', 'KI-Beratung')}</div>
        <div style="position:absolute;left:40px;right:40px;bottom:96px;${typeStyle(display, 50, 1.02)}">${cv('claims.0', 'Klarheit vor Komplexität.')}</div>
        <div style="position:absolute;left:40px;bottom:36px">${mark('horizontal', 30, 300)}</div>
      </div>
      <div class="sheet" style="left:690px;top:120px;width:780px;height:439px">
        <div style="position:absolute;left:0;top:0;bottom:0;width:390px;padding:34px">
          ${mark('horizontal', 24, 220)}
          <div class="label" style="margin-top:96px">${cv('offer', 'KI-Beratung')}</div>
          <div style="margin-top:12px;${typeStyle(display, 38, 1.05)}">${cv('tagline', 'KI verstehen, bevor man entscheidet.')}</div>
          <div class="muted" style="position:absolute;left:34px;bottom:30px;font-size:11px">${esc(name)} · ${G.year}</div>
        </div>
        <div style="position:absolute;left:390px;top:0;right:0;bottom:0">${img(kv2)}</div>
      </div>`
    return page(def, { stage, band: band3(def, { points: ['LinkedIn-Post 1080 × 1080', 'Titelfolie 16 : 9', 'Bild ohne Text, Schrift als Ebene'], text: 'Headline in der Display-Rolle, Lockup klein unten links. Auf Fotos die helle Version auf einer ruhigen Stelle.' }) })
  }

  R.primitives = (def) => {
    const p = G.primitives || { unit: 8, radius: { control: 0, card: 0, pill: 999 }, stroke: [1], grid: { columns: 12 }, motion: { ease: 'cubic-bezier(.2,.8,.2,1)', ms: 200 } }
    const steps = [1, 2, 3, 4, 6, 8, 12, 16]
    const bez = (p.motion.ease.match(/cubic-bezier\(([^)]+)\)/)?.[1] || '.2,.8,.2,1').split(',').map(Number)
    const curve = `M0,140 C${bez[0] * 220},${140 - bez[1] * 140} ${bez[2] * 220},${140 - bez[3] * 140} 220,0`
    const cell = (title, inner, note) => `<div class="cell"><span class="label">${title}</span>${inner}${note ? `<p class="note">${note}</p>` : ''}</div>`
    const stage = `<div class="cells" style="grid-template-columns:repeat(3,1fr);grid-template-rows:1fr 1fr">
      ${cell('Abstand', `<div style="display:flex;align-items:flex-end;gap:14px">${steps.map((s) => `<div style="display:grid;gap:6px;justify-items:center"><div style="width:${Math.min(s * p.unit * 0.8, 110)}px;height:${Math.min(s * p.unit * 0.8, 110)}px;background:var(--accent);opacity:.85"></div><span class="spec">${s * p.unit}</span></div>`).join('')}</div>`, `Einheit ${p.unit} px`).replace('class="cell"', 'class="cell nb nt"')}
      ${cell('Radius', `<div style="display:flex;gap:26px">${[['Steuerung', p.radius.control], ['Karte', p.radius.card], ['Pille', p.radius.pill]].map(([n, r]) => `<div style="display:grid;gap:8px;justify-items:center"><div style="width:92px;height:${n === 'Pille' ? 40 : 92}px;border:1.5px solid var(--ink);border-radius:${Math.min(r, 46)}px"></div><span class="spec">${n} ${r >= 999 ? '∞' : r}</span></div>`).join('')}</div>`).replace('class="cell"', 'class="cell nt"')}
      ${cell('Strich', `<div style="display:grid;gap:22px;width:300px">${p.stroke.map((s) => `<div style="display:flex;align-items:center;gap:16px"><div style="flex:1;border-top:${s}px solid var(--ink)"></div><span class="spec">${s} px</span></div>`).join('')}</div>`).replace('class="cell"', 'class="cell nt"')}
      ${cell('Tiefe', `<div style="display:flex;gap:28px">${['none', p.shadow || '0 1px 2px rgba(0,0,0,.06), 0 8px 24px -8px rgba(0,0,0,.22)'].map((s, i) => `<div style="width:120px;height:90px;background:var(--ground);border:1px solid var(--line);border-radius:var(--r-card);box-shadow:${esc(s)}" class="spec"><div style="padding:10px">${i ? 'Ebene 1' : 'Fläche'}</div></div>`).join('')}</div>`).replace('class="cell"', 'class="cell nb"')}
      ${cell('Raster', `<div style="display:grid;grid-template-columns:repeat(${p.grid.columns},1fr);gap:6px;width:360px;height:150px">${Array.from({ length: p.grid.columns }, () => '<div style="background:var(--accent);opacity:.18"></div>').join('')}</div>`, `${p.grid.columns} Spalten${p.grid.gutter ? ` · Abstand ${p.grid.gutter} px` : ''}${p.grid.margin ? ` · Rand ${p.grid.margin} px` : ''}`)}
      ${cell('Bewegung', `<svg width="240" height="160" viewBox="-10 -10 240 160" style="overflow:visible"><path d="M0,140 L220,140 M0,140 L0,0" stroke="var(--line)" fill="none"/><path d="${curve}" stroke="var(--accent)" stroke-width="2" fill="none"/></svg>`, `${esc(p.motion.ease)} · ${p.motion.ms} ms`)}
    </div>`
    return page(def, { stage, band: band3(def, { points: [`Einheit ${p.unit} px`, `Radius ${p.radius.control} / ${p.radius.card}`, `Bewegung ${p.motion.ms} ms`], text: 'Alle Abstände sind Vielfache der Einheit. Linien statt Schatten gliedern; Tiefe nur für schwebende Ebenen.' }) })
  }

  R.buttons = (def) => {
    const states = [['Ruhe', ''], ['Hover', 's-hover'], ['Gedrückt', 's-pressed'], ['Fokus', 's-focus'], ['Aus', 's-off']]
    const kinds = [['Primär', 'primary', 'Gespräch anfragen'], ['Sekundär', 'secondary', 'Mehr erfahren'], ['Text', 'text', 'Zum Ablauf']]
    const stage = `<div class="rows" style="grid-template-rows:70px repeat(3,1fr)">
      <div class="row" style="grid-template-columns:230px repeat(5,1fr)"><div></div>${states.map(([s]) => `<div class="label" style="display:flex;align-items:center;padding-left:23px;border-left:1px solid var(--line)">${s}</div>`).join('')}</div>
      ${kinds.map(([k, cls, text]) => `<div class="row" style="grid-template-columns:230px repeat(5,1fr)"><div style="display:flex;align-items:center;padding-left:67px;font-weight:500">${k}</div>` +
        states.map(([, s]) => `<div style="display:flex;align-items:center;padding-left:23px;border-left:1px solid var(--line)"><span class="btn ${cls} ${s}">${text}</span></div>`).join('') + '</div>').join('')}
    </div>`
    return page(def, { stage, band: band3(def, { points: ['Ein Primär-Button pro Ansicht', `Höhe 40 px, Radius ${G.primitives?.radius.control ?? 0} px`, 'Fokus immer sichtbar'], text: 'Hover hellt die Fläche leicht auf, Gedrückt senkt um 1 px. Deaktivierte Buttons bleiben lesbar, nehmen aber zurück.' }) })
  }

  R.components = (def) => {
    const kv = kvs[0] || moodImage
    const services = content.services || [{ title: 'Orientierung', text: 'Was KI für Ihr Geschäft bedeutet – in einem Tag.' }]
    const stage = `
      <div style="position:absolute;left:0;top:0;right:0;height:120px;display:flex;align-items:center;gap:40px;padding:0 67px;border-bottom:1px solid var(--line)">
        ${mark('horizontal', 30, 260)}<div style="display:flex;gap:28px;margin-left:auto;font-size:14px"><span>Leistungen</span><span>Ablauf</span><span>Über mich</span><span>Kontakt</span></div><span class="btn primary">Gespräch anfragen</span>
      </div>
      <div class="cells" style="top:120px;grid-template-columns:repeat(4,1fr)">
        <div class="cell nb nt" style="align-items:flex-start;flex-direction:column;justify-content:center;padding:0 40px 0 67px;gap:8px"><span class="label">Eingabe</span><div class="field" style="width:100%">Ihre E-Mail-Adresse</div><span class="spec">Ich melde mich innerhalb von zwei Werktagen.</span></div>
        <div class="cell nt" style="flex-direction:column;gap:12px"><span class="label">Badge</span><div style="display:flex;gap:8px"><span class="badge">Neu</span><span class="badge" style="background:var(--accent);color:var(--on-accent);border-color:transparent">Workshop</span><span class="badge" style="background:var(--deep);color:var(--on-deep);border-color:transparent">2 Plätze</span></div></div>
        <div class="cell nt"><span class="label">Karte</span><div style="width:270px;border:1px solid var(--line);border-radius:var(--r-card);overflow:hidden;background:var(--ground)"><div style="position:relative;height:120px">${img(kv)}</div><div style="padding:16px"><div style="font-family:var(--head-ff);font-weight:var(--head-fw);letter-spacing:var(--head-ls);font-size:19px">${t(services[0].title)}</div><div class="spec" style="margin-top:6px">${t(services[0].text)}</div><div style="margin-top:12px;font-size:13px;text-decoration:underline;text-underline-offset:3px">Mehr erfahren</div></div></div></div>
        <div class="cell nt" style="flex-direction:column;align-items:stretch;justify-content:center;padding:0 30px"><span class="label">Listenzeile</span>
          ${(content.process || [{ title: 'Gespräch', text: '30 Minuten' }, { title: 'Bestandsaufnahme', text: '2 Wochen' }, { title: 'Pilot', text: '6 Wochen' }]).slice(0, 3).map((s, i) => `<div style="display:grid;grid-template-columns:34px 1fr auto;align-items:center;padding:14px 0;border-top:1px solid var(--line)"><span class="label">${String(i + 1).padStart(2, '0')}</span><span>${t(s.title)}</span><span class="spec">${t(s.text)} →</span></div>`).join('')}
        </div>
      </div>`
    return page(def, { stage, band: band3(def, { points: ['Navigation', 'Eingabe, Badge, Karte', 'Listenzeile'], text: 'Komponenten aus den Primitives gebaut: Einheit, Radius, Linien und die Farben der Palette.' }) })
  }

  R.hero = (def) => {
    if (own[def.id]) return page(def, { cls: 'full', stage: `<div class="own" data-own="${esc(def.id)}"></div>` })
    const kv = kvs[0] || moodImage
    const stage = `
      <div class="chrome"><i></i><i></i><i></i><span>${cv('contact.web', 'marke.de')}</span></div>
      <div style="position:absolute;left:0;right:0;top:38px;height:92px;display:flex;align-items:center;gap:40px;padding:0 67px">
        ${mark('horizontal', 30, 260)}<div style="display:flex;gap:28px;margin-left:auto;font-size:14px"><span>Leistungen</span><span>Ablauf</span><span>Über mich</span></div><span class="btn primary">Gespräch anfragen</span>
      </div>
      <div style="position:absolute;left:67px;top:200px;width:700px">
        <div class="label">${cv('offer', 'KI-Beratung')}${content.audience ? ' · ' + cv('audience') : ''}</div>
        <h1 style="margin-top:22px;${typeStyle(display, 84, 1.02)}">${cv('claims.0', 'Klarheit vor Komplexität.')}</h1>
        <p style="margin-top:26px;font-size:19px;line-height:29px;max-width:560px" class="muted">${cv('tagline', 'Ich übersetze künstliche Intelligenz in Entscheidungen, die Führungskräfte heute treffen können.')}</p>
        <div style="display:flex;gap:16px;margin-top:38px"><span class="btn primary" style="height:48px;padding:0 24px">Gespräch anfragen</span><span class="btn secondary" style="height:48px;padding:0 24px">Ablauf ansehen</span></div>
      </div>
      <div style="position:absolute;left:860px;top:150px;right:67px;bottom:60px;border-radius:var(--r-card);overflow:hidden">${img(kv)}</div>`
    return page(def, { cls: 'full', stage })
  }

  R.section = (def) => {
    if (own[def.id]) return page(def, { stage: `<div class="own" data-own="${esc(def.id)}"></div>`, band: band3(def, {}) })
    const items = (content.services || content.process || [{ title: '{{Orientierung}}', text: '{{Was KI für Ihr Geschäft bedeutet – in einem Tag.}}' }, { title: '{{Pilot}}', text: '{{Ein Anwendungsfall, messbar in sechs Wochen.}}' }, { title: '{{Begleitung}}', text: '{{Entscheidungen mit Ihrem Führungsteam vorbereiten.}}' }]).slice(0, 4)
    const stage = `
      <div style="position:absolute;left:67px;top:56px;width:900px"><div class="label">${content.services ? 'Leistungen' : 'Ablauf'}</div>
        <h2 style="margin-top:16px;${typeStyle(head, 46, 1.08)}">${t(pageText(def.id).title || (content.services ? 'Was ich für Sie tue' : 'So arbeiten wir'))}</h2></div>
      <div class="cells" style="top:250px;grid-template-columns:repeat(${items.length},1fr)">
        ${items.map((s, i) => `<div class="cell ${i ? '' : 'nb'}" style="align-items:flex-start;justify-content:flex-start;flex-direction:column;padding:30px ${i ? 23 : 23}px 0 ${i ? 23 : 67}px;gap:14px"><span class="label" style="position:static">${String(i + 1).padStart(2, '0')}</span><div style="${typeStyle(head, 26, 1.15)}">${t(s.title)}</div><div class="muted" style="font-size:15px;line-height:23px">${t(s.text)}</div></div>`).join('')}
      </div>`
    return page(def, { stage, band: band3(def, { points: ['Abschnitt der Website', 'Inhalte aus „Marke · Inhalt“', 'Raster der Primitives'], text: 'Eine Inhaltssektion im neuen Stil: Label, Überschrift in der Head-Rolle, drei bis vier Punkte im Raster.' }) })
  }

  R.reference = (def) => {
    const refs = G.references.filter((r) => r.src).slice(0, 8)
    const cols = refs.length > 6 ? 4 : refs.length > 2 ? 3 : Math.max(1, refs.length)
    const rows = Math.max(1, Math.ceil(refs.length / cols))
    const stage = `<div class="thumbs" style="grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr)">
      ${refs.map((r) => `<div><img src="${esc(url(r.src))}" alt="" style="object-fit:contain;padding:18px"><span class="tag label ink">${esc(r.id)}${r.note ? ' · ' + esc(r.note) : ''}</span></div>`).join('') || '<div><div class="img-ph">Keine Referenzbilder</div></div>'}
    </div>`
    return page(def, {
      stage,
      band: band3(def, {
        lead: 'Nur zum Vergleich – lokal, nicht teilen.',
        points: G.references.slice(0, 4).map((r) => r.note || r.url ? `${r.id}: ${r.note || r.url}` : r.id),
        text: `Die Referenzen bleiben Eigentum ihrer Urheber. Übernommen wurde nur die Bauweise (DNA), nie Inhalt, Zeichen oder Bilder. ${D.attribution || ''}.`,
      }),
    })
  }

  // ── Render ───────────────────────────────────────────────────────────────
  const params = new URLSearchParams(location.search)
  const only = params.get('page')
  const defs = (D.pages || []).filter((def) => !only || def.id === only)
  document.body.className = only ? 'one' : 'all'
  document.body.innerHTML = defs.map((def) => (R[def.key] || ((d) => page(d)))(def)).join('') || `<p style="padding:40px">Seite ${esc(only)} gibt es nicht.</p>`
  if (defs.length === 1) document.title = `${defs[0].id} ${defs[0].title} · ${G.title}`

  // Own HTML of free pages: in a shadow root, so its styles stay inside the stage.
  for (const host of document.querySelectorAll('[data-own]')) {
    const shadow = host.attachShadow({ mode: 'open' })
    shadow.innerHTML = `<style>:host{all:initial;position:absolute;inset:0;display:block;overflow:hidden;color:var(--ink);font-family:var(--body-ff);font-size:14px;line-height:21px}</style>` + own[host.dataset.own]
  }

  // Long texts shrink (down to 72 %); what still does not fit is flagged for `taste check`.
  const fit = () => {
    for (const el of document.querySelectorAll('[data-fit]')) {
      let scale = 1
      el.style.fontSize = ''
      const base = parseFloat(getComputedStyle(el).fontSize)
      while (el.scrollHeight > el.clientHeight + 1 && scale > 0.72) {
        scale -= 0.04
        el.style.fontSize = base * scale + 'px'
        for (const child of el.querySelectorAll('p, li, dd, td, .spec, .lead')) child.style.lineHeight = '1.42'
      }
      if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) el.dataset.overflow = '1'
      else delete el.dataset.overflow
    }
  }
  const fitWidth = () => {
    for (const el of document.querySelectorAll('[data-fitw]')) {
      const span = el.firstElementChild
      if (!span) continue
      const room = el.clientWidth - 46
      const size = parseFloat(getComputedStyle(span).fontSize)
      if (span.scrollWidth > room) span.style.fontSize = Math.max(8, Math.floor(size * room / span.scrollWidth)) + 'px'
    }
  }
  const ready = () => { fitWidth(); fit(); document.documentElement.dataset.ready = '1' }
  Promise.all([document.fonts.ready, ...[...document.images].map((im) => im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r }))])
    .then(() => requestAnimationFrame(() => requestAnimationFrame(ready)))
})()
