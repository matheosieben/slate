import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { HttpError, isMissing } from './http.ts'

/**
 * Serves the Geist fonts to HTML artefacts on the canvas (sandboxed iframes have an opaque
 * origin, so fonts need CORS). Use in an html file:
 *   <link rel="stylesheet" href="/fonts/geist.css">
 *   font-family: 'Geist' | 'Geist Serif' | 'Geist Mono'
 */
const files: Record<string, string> = {
  'Geist-Variable.woff2': 'geist-sans/Geist-Variable.woff2',
  'Geist-Italic-Variable.woff2': 'geist-sans/Geist-Italic[wght].woff2',
  'GeistSerif-Variable.woff2': 'geist-serif/GeistSerifVF.woff2',
  'GeistMono-Variable.woff2': 'geist-mono/GeistMono-Variable.woff2',
}

const css = `@font-face { font-family: 'Geist'; src: url('/fonts/Geist-Variable.woff2') format('woff2'); font-weight: 100 900; font-style: normal; font-display: block; }
@font-face { font-family: 'Geist'; src: url('/fonts/Geist-Italic-Variable.woff2') format('woff2'); font-weight: 100 900; font-style: italic; font-display: block; }
@font-face { font-family: 'Geist Serif'; src: url('/fonts/GeistSerif-Variable.woff2') format('woff2'); font-weight: 100 900; font-display: block; }
@font-face { font-family: 'Geist Mono'; src: url('/fonts/GeistMono-Variable.woff2') format('woff2'); font-weight: 100 900; font-display: block; }
`

export function createFonts(geistDirectory: string) {
  async function serve(request: IncomingMessage, response: ServerResponse, name: string) {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' }
    if (name === 'geist.css') {
      response.writeHead(200, { ...headers, 'Content-Type': 'text/css; charset=utf-8' })
      return void response.end(request.method === 'HEAD' ? undefined : css)
    }
    const rel = files[name]
    if (!rel) throw new HttpError(404, 'Font does not exist')
    const path = join(geistDirectory, rel)
    const info = await stat(path).catch((error: unknown) => {
      if (isMissing(error)) throw new HttpError(404, 'Font does not exist')
      throw error
    })
    response.writeHead(200, { ...headers, 'Content-Type': 'font/woff2', 'Content-Length': info.size })
    if (request.method === 'HEAD') return void response.end()
    createReadStream(path).pipe(response)
  }
  return { serve }
}
