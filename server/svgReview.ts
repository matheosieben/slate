import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

/**
 * Renders a visual QA contact sheet (`review-sheet.png`) of agent-authored SVG files inside `cwd`,
 * showing each SVG at hero size on light & dark grounds plus 64 px and 24 px legibility checks
 * (with faint dashed viewBox borders so clipping or uneven padding is immediately obvious).
 */
export async function renderSvgReviewSheet(cwd: string, files: string[]): Promise<string | undefined> {
  if (!files.length) return undefined
  const entries: { name: string; dataUri: string }[] = []
  for (const name of files) {
    try {
      const svg = await readFile(join(cwd, name), 'utf8')
      const dataUri = `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`
      entries.push({ name, dataUri })
    } catch {
      /* Skip unreadable file; validation handles missing outputs. */
    }
  }
  if (!entries.length) return undefined

  const browser = await chromium.launch({ executablePath: process.env.SLATE_CHROMIUM || undefined }).catch(() => undefined)
  if (!browser) return undefined
  try {
    const rowHeight = 310
    const height = Math.min(1600, 56 + entries.length * rowHeight)
    const page = await browser.newPage({ viewport: { width: 1120, height }, deviceScaleFactor: 2 })
    const rows = entries.map(({ name, dataUri }) => `
      <section class="row">
        <header><strong>${name}</strong><span>viewBox border dashed · check balance, proportions, negative space, small-size legibility &amp; zero stray boxes</span></header>
        <div class="grid">
          <div class="tile light"><img src="${dataUri}" alt="${name}" /><em>Light (#F5F4ED)</em></div>
          <div class="tile dark"><img src="${dataUri}" alt="${name}" /><em>Dark (#161618)</em></div>
          <div class="tile sizes">
            <div class="size-pair light"><img class="s64" src="${dataUri}" alt="" /><img class="s24" src="${dataUri}" alt="" /></div>
            <div class="size-pair dark"><img class="s64" src="${dataUri}" alt="" /><img class="s24" src="${dataUri}" alt="" /></div>
            <em>64 px &amp; 24 px</em>
          </div>
        </div>
      </section>
    `).join('\n')
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body { background: #1e1e1e; color: #e6e7e0; font: 500 12px/1.4 -apple-system, sans-serif; padding: 18px 20px; }
      .row { margin-bottom: 18px; }
      header { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 8px; }
      header strong { font-size: 13px; color: #fff; }
      header span { font-size: 11px; color: #9a9a9a; }
      .grid { display: grid; grid-template-columns: 1fr 1fr 240px; gap: 12px; }
      .tile { position: relative; height: 260px; border-radius: 8px; display: grid; place-items: center; padding: 24px; border: 1px solid #333; }
      .tile.light { background: #f5f4ed; color: #564941; }
      .tile.dark { background: #161618; color: #a1a1a6; }
      .tile > img { width: 196px; height: 196px; object-fit: contain; outline: 1px dashed rgba(128,128,128,.35); }
      .tile em { position: absolute; left: 10px; bottom: 8px; font: 500 10px/1 monospace; opacity: .75; }
      .tile.sizes { background: #262628; display: flex; flex-direction: column; justify-content: center; gap: 16px; padding: 20px; }
      .size-pair { display: flex; align-items: center; justify-content: center; gap: 22px; padding: 14px; border-radius: 6px; }
      .size-pair.light { background: #f5f4ed; }
      .size-pair.dark { background: #161618; }
      .s64 { width: 64px; height: 64px; object-fit: contain; }
      .s24 { width: 24px; height: 24px; object-fit: contain; }
    </style></head><body>${rows}</body></html>`
    await page.setContent(html, { waitUntil: 'load' })
    const out = join(cwd, 'review-sheet.png')
    await page.screenshot({ path: out, fullPage: true })
    return out
  } catch {
    return undefined
  } finally {
    await browser.close()
  }
}
