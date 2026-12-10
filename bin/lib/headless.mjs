// Headless Chromium for agents: real screenshots (`?capture=1`) and invisible agent tabs
// (`?agent=1`) that run bridge commands when no Slate tab is open in the user's browser.
import { BASE, ROOT } from './files.mjs'
import { SlateError } from './errors.mjs'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const VIEWPORT = { width: 1600, height: 1000 }

async function bridgeStatus(board) {
  const res = await fetch(`${BASE}/api/bridge/${encodeURIComponent(board)}/status`)
  return res.ok ? res.json() : { connected: false, tabs: [] }
}

export class Headless {
  #browser
  #launching
  /** board → { page, tab, used } */
  #agents = new Map()
  #busy = 0
  #idleSince = Date.now()
  #timer
  #log

  /**
   * @param {{ idleMs?: number, handoffMs?: number, log?: (msg: string) => void }} options
   * idleMs: an unused agent tab closes after this long (if it runs no generation);
   * handoffMs: … or after this long once a user tab for the board is open.
   */
  constructor({ idleMs = 10 * 60_000, handoffMs = 30_000, log = () => {} } = {}) {
    this.idleMs = idleMs
    this.handoffMs = handoffMs
    this.#log = log
  }

  async browser() {
    if (this.#browser?.isConnected()) return this.#browser
    this.#launching ??= (async () => {
      let chromium
      try {
        ;({ chromium } = await import('playwright-core'))
      } catch {
        throw new SlateError(`playwright-core fehlt. Im Slate-Ordner: cd ${ROOT} && npm ci`)
      }
      // Playwright's own headless shell (npx playwright-core install chromium-headless-shell).
      const browser = await chromium.launch({ executablePath: process.env.SLATE_CHROMIUM || undefined }).catch((error) => {
        throw new SlateError(`${error.message}\nEinmalig ausführen: cd ${ROOT} && npx playwright-core install chromium-headless-shell`)
      })
      browser.on('disconnected', () => {
        this.#browser = undefined
        this.#agents.clear()
      })
      this.#browser = browser
      return browser
    })().finally(() => { this.#launching = undefined })
    return this.#launching
  }

  /** Opens (or reuses) an invisible agent tab for `board` and waits until the bridge knows it. */
  async agentTab(board) {
    const known = this.#agents.get(board)
    if (known && !known.page.isClosed()) {
      known.used = Date.now()
      return known.tab
    }
    const browser = await this.browser()
    const page = await browser.newPage({ viewport: VIEWPORT })
    try {
      await page.goto(`${BASE}/?board=${encodeURIComponent(board)}&agent=1`)
      await page.waitForFunction(() => window.slate?.editor && window.slate.tab && document.querySelector('.canvas:not([inert])'), null, { timeout: 30_000 })
      const tab = await page.evaluate(() => window.slate.tab)
      for (let i = 0; i < 60; i++) {
        if ((await bridgeStatus(board)).tabs?.some((entry) => entry.tab === tab)) {
          this.#agents.set(board, { page, tab, used: Date.now() })
          this.#log(`agent tab opened for board "${board}"`)
          this.#schedule()
          return tab
        }
        await sleep(250)
      }
      throw new SlateError('Der unsichtbare Slate-Tab hat sich nicht bei der Bridge gemeldet.')
    } catch (error) {
      await page.close().catch(() => {})
      throw error instanceof SlateError ? error : new SlateError(`Unsichtbarer Slate-Tab konnte nicht geöffnet werden: ${error.message}`)
    }
  }

  /** Marks the board's agent tab as used (keeps it open). */
  touch(board) {
    const known = this.#agents.get(board)
    if (known) known.used = Date.now()
  }

  /** Screenshot of the real page (iframes, fonts, everything) – frames/shapes or the whole page. */
  async shot(board, targets, out, { scale = 2, type = 'png' } = {}) {
    this.#busy++
    let page
    try {
      page = await (await this.browser()).newPage({ viewport: VIEWPORT, deviceScaleFactor: scale })
      await page.goto(`${BASE}/?board=${encodeURIComponent(board)}&capture=1`)
      await page.waitForFunction(() => window.slate?.editor && document.querySelector('.canvas:not([inert])'), null, { timeout: 20_000 })
      const clip = await page.evaluate(async (targets) => {
        const editor = window.slate.editor
        const shapes = [...editor.getCurrentPageShapes()]
        const find = (ref) => {
          const id = ref.startsWith('shape:') ? ref : `shape:${ref}`
          return editor.getShape(id) ??
            shapes.find((s) => s.type === 'frame' && s.props.name.trim().toLowerCase() === ref.trim().toLowerCase()) ??
            shapes.find((s) => s.type === 'html' && s.props.title.trim().toLowerCase() === ref.trim().toLowerCase())
        }
        const missing = targets.filter((t) => !find(t))
        if (missing.length) return { missing }
        const ids = targets.length ? targets.map((t) => find(t).id) : shapes.map((s) => s.id)
        if (!ids.length) return null
        const boxes = ids.map((id) => editor.getShapePageBounds(id))
        const minX = Math.min(...boxes.map((b) => b.minX))
        const minY = Math.min(...boxes.map((b) => b.minY))
        const maxX = Math.max(...boxes.map((b) => b.maxX))
        const maxY = Math.max(...boxes.map((b) => b.maxY))
        editor.selectNone()
        editor.zoomToBounds({ x: minX, y: minY, w: maxX - minX, h: maxY - minY }, { inset: 160, immediate: true })
        await document.fonts.ready
        const tl = editor.pageToViewport({ x: minX, y: minY })
        const br = editor.pageToViewport({ x: maxX, y: maxY })
        // extra room on top for frame labels
        return { x: tl.x - 24, y: tl.y - 40, width: br.x - tl.x + 48, height: br.y - tl.y + 64 }
      }, targets)
      if (!clip) throw new SlateError('Nichts auf dem Canvas für einen Screenshot.')
      if (clip.missing) throw new SlateError(`Nicht gefunden: ${clip.missing.join(', ')} (Ebenen-ID oder Rahmenname)`)
      await page.waitForLoadState('networkidle').catch(() => {})
      await sleep(600)
      const box = {
        x: Math.max(0, clip.x), y: Math.max(0, clip.y),
        width: Math.min(VIEWPORT.width, clip.width), height: Math.min(VIEWPORT.height, clip.height),
      }
      await page.screenshot({ path: out, clip: box, type, ...(type === 'jpeg' ? { quality: 82 } : {}) })
      return { width: Math.round(box.width * scale), height: Math.round(box.height * scale) }
    } finally {
      await page?.close().catch(() => {})
      this.#busy--
      this.#idleSince = Date.now()
      this.#schedule()
    }
  }

  /** Renders an image URL of the Slate server (e.g. an SVG asset) to PNG, at most `maxSide` px. */
  async render(url, size, maxSide = 768) {
    const scale = Math.min(1, maxSide / Math.max(size.w, size.h, 1))
    const width = Math.max(1, Math.round(size.w * scale))
    const height = Math.max(1, Math.round(size.h * scale))
    this.#busy++
    let page
    try {
      page = await (await this.browser()).newPage({ viewport: { width, height } })
      await page.setContent(`<style>html,body{margin:0;background:transparent}img{display:block;width:${width}px;height:${height}px}</style><img src="${BASE}${url}">`)
      await page.waitForFunction(() => document.images[0]?.complete, null, { timeout: 10_000 })
      return await page.screenshot({ type: 'png', omitBackground: true })
    } finally {
      await page?.close().catch(() => {})
      this.#busy--
      this.#idleSince = Date.now()
      this.#schedule()
    }
  }

  #schedule() {
    if (this.#timer) return
    this.#timer = setInterval(() => void this.#reap(), 15_000)
    this.#timer.unref?.()
  }

  /** Closes agent tabs nobody needs any more, then the browser once it is idle. */
  async #reap() {
    const now = Date.now()
    for (const [board, agent] of this.#agents) {
      if (agent.page.isClosed()) {
        this.#agents.delete(board)
        continue
      }
      const idle = now - agent.used
      if (idle < Math.min(this.idleMs, this.handoffMs)) continue
      const status = await bridgeStatus(board).catch(() => ({ tabs: [] }))
      const userTab = status.tabs?.some((entry) => !entry.agent)
      if (idle < this.idleMs && !userTab) continue
      if (await this.#running(board, agent.tab)) continue
      this.#agents.delete(board)
      await agent.page.close().catch(() => {})
      this.#idleSince = Date.now()
      this.#log(`agent tab closed for board "${board}"${userTab ? ' (user tab is open)' : ''}`)
    }
    if (!this.#agents.size && !this.#busy && now - this.#idleSince > 60_000) {
      clearInterval(this.#timer)
      this.#timer = undefined
      const browser = this.#browser
      this.#browser = undefined
      await browser?.close().catch(() => {})
    }
  }

  /** Does the agent tab still run a generation? (Unknown counts as yes while the tab exists.) */
  async #running(board, tab) {
    try {
      const res = await fetch(`${BASE}/api/bridge/${encodeURIComponent(board)}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cmd: 'runs', tab }),
      })
      if (res.status === 410) return false
      const body = await res.json()
      return !body.ok || body.result?.runs?.length > 0
    } catch {
      return true
    }
  }

  async close() {
    clearInterval(this.#timer)
    this.#timer = undefined
    this.#agents.clear()
    const browser = this.#browser
    this.#browser = undefined
    await browser?.close().catch(() => {})
  }
}
