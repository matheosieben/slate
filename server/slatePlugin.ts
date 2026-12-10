import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { JOB_UPDATE } from '../shared/pipeline.ts'
import { BOARD_CHANGED } from '../shared/slate.ts'
import { BRAND_CHANGED } from '../shared/brand.ts'
import { HISTORY_CHANGED } from '../shared/history.ts'
import { INSPIRATION_CHANGED } from '../shared/inspiration.ts'
import { CLIPBOARD_CHANGED } from '../shared/clipboard.ts'
import { BOARD_REMOVED } from '../shared/boards.ts'
import { designFiles } from './tasteFiles.ts'
import { createAssets } from './assets.ts'
import { createBoardAdmin } from './boardAdmin.ts'
import { createBoards } from './boards.ts'
import { createBrands } from './brands.ts'
import { createChat } from './chat.ts'
import { createClipboard } from './clipboard.ts'
import { setupBridge } from './bridge.ts'
import { createExports } from './exports.ts'
import { createFonts } from './fonts.ts'
import { createGeneration } from './generate.ts'
import { HttpError, sendJson } from './http.ts'
import { createHistory } from './history.ts'
import { createInspiration } from './inspiration.ts'
import { watchBoards } from './watch.ts'

export function slatePlugin(): Plugin {
  let stopGeneration: (() => Promise<void>) | undefined
  let stopWatching: (() => void) | undefined
  let stopBrands: (() => void) | undefined
  let stopInspiration: (() => void) | undefined
  let stopClipboard: (() => void) | undefined

  return {
    name: 'slate',
    apply: 'serve',
    configureServer(server) {
      const boardsDirectory = resolve(server.config.root, 'boards')
      const assetsDirectory = resolve(server.config.root, 'assets')
      mkdirSync(boardsDirectory, { recursive: true })
      mkdirSync(assetsDirectory, { recursive: true })
      const brandsDirectory = resolve(server.config.root, 'brands')
      const exportsDirectory = resolve(server.config.root, 'exports')
      mkdirSync(brandsDirectory, { recursive: true })
      const brands = createBrands(brandsDirectory, (name) => server.ws.send(BRAND_CHANGED, { name }), {
        assetsDir: assetsDirectory, exportsDir: exportsDirectory,
      })
      stopBrands = brands.close

      const boards = createBoards(boardsDirectory)
      const design = designFiles(server.config.root, assetsDirectory, 'http://127.0.0.1:' + server.config.server.port)
      const assets = createAssets(assetsDirectory)
      const saveExport = createExports(exportsDirectory)
      const fonts = createFonts(resolve(server.config.root, 'node_modules/geist/dist/fonts'))
      const history = createHistory(assetsDirectory, (board) => server.ws.send(HISTORY_CHANGED, { board }))
      const generation = createGeneration(assetsDirectory, (update) => server.ws.send(JOB_UPDATE, update), history.changed)
      stopGeneration = generation.close
      const bridge = setupBridge(server, (board, cmd, args, result, by) => {
        void history.record(board, cmd, args, result, by).catch((error: unknown) => server.config.logger.warn(`Slate history: ${String(error)}`))
      })
      const chat = createChat(server.config.root)
      const inspiration = createInspiration(
        resolve(server.config.root, 'inspiration'),
        assetsDirectory,
        bridge,
        () => server.ws.send(INSPIRATION_CHANGED, {}),
        (message) => server.config.logger.warn(message),
      )
      stopInspiration = inspiration.close
      const boardAdmin = createBoardAdmin(server.config.root, boardsDirectory, assetsDirectory, brandsDirectory, {
        exclusive: boards.exclusive,
        inspiration,
        removed: (name, to) => server.ws.send(BOARD_REMOVED, { name, ...(to ? { to } : {}) }),
        changed: () => server.ws.send(BOARD_CHANGED, { name: '' }),
      })
      const clipboard = createClipboard(
        server.config.root,
        assetsDirectory,
        () => server.ws.send(CLIPBOARD_CHANGED, {}),
        (message) => server.config.logger.warn(message),
      )
      stopClipboard = clipboard.close
      stopWatching = watchBoards(
        boardsDirectory,
        boards.externalRevision,
        (name) => server.ws.send(BOARD_CHANGED, { name }),
        (error) => server.config.logger.error(`Slate board watcher: ${String(error)}`),
      )

      server.middlewares.use((request, response, next) => {
        const path = (request.url ?? '').split('?')[0]
        const handle = async () => {
          if (path === '/api/boards' || path.startsWith('/api/boards/')) {
            return boards.handle(request, response, path)
          }
          if (path === '/api/board-admin' || path.startsWith('/api/board-admin/')) {
            return boardAdmin.handle(request, response, path.slice('/api/board-admin'.length))
          }
          if (path === '/api/brands' || path.startsWith('/api/brands/')) {
            return brands.handle(request, response, path.slice('/api/brands'.length).replace(/^\//, ''))
          }
          if (path === '/api/inspiration' || path.startsWith('/api/inspiration/')) {
            return inspiration.handle(request, response, path.slice('/api/inspiration'.length))
          }
          if (path === '/api/clipboard' || path.startsWith('/api/clipboard/')) {
            return clipboard.handle(request, response, path.slice('/api/clipboard'.length))
          }
          if (path === '/api/chat' || path.startsWith('/api/chat/')) {
            return chat.handle(request, response, path.slice('/api/chat'.length) + (request.url?.includes('?') ? request.url.slice(request.url.indexOf('?')) : ''))
          }
          if (path.startsWith('/api/history/')) {
            return history.handle(request, response, path.slice('/api/history'.length) + (request.url?.includes('?') ? request.url.slice(request.url.indexOf('?')) : ''))
          }
          if (path.startsWith('/api/generate/')) {
            return generation.handle(request, response, path.slice('/api/generate/'.length))
          }
          if (path.startsWith('/api/exports/')) {
            return saveExport(request, response, path.slice('/api/exports/'.length))
          }
          if (path.startsWith('/api/design/')) return design(request, response, path.slice('/api/design/'.length))
          if (path.startsWith('/api/assets/')) {
            return assets.upload(request, response, path.slice('/api/assets/'.length))
          }
          if (path.startsWith('/assets/')) {
            return assets.serve(request, response, path.slice('/assets/'.length))
          }
          if (path.startsWith('/fonts/')) {
            return fonts.serve(request, response, path.slice('/fonts/'.length))
          }
          next()
        }

        void handle().catch((error: unknown) => {
          if (error instanceof HttpError) sendJson(response, error.status, { error: error.message })
          else {
            server.config.logger.error(`Slate request failed: ${String(error)}`)
            if (!response.headersSent) sendJson(response, 500, { error: 'Slate request failed' })
            else response.destroy()
          }
        })
      })
    },
    async closeBundle() {
      stopWatching?.()
      stopBrands?.()
      stopInspiration?.()
      stopClipboard?.()
      await stopGeneration?.()
    },
  }
}
