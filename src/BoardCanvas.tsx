import { useCallback, useEffect, useMemo, useState } from 'react'
import { DefaultDashStyle, DefaultFillStyle, Tldraw, type Editor, type TLComponents, type TLShape } from 'tldraw'
import { boardAssets } from './assets'
import { installAreaAdoption } from './areas/model'
import { installBridge } from './bridge/installBridge'
import { assetUrls } from './fonts'
import { PipelineBoardContext } from './pipeline/boardContext'
import { ConnectionBindingUtil, ConnectionShapeUtil, keepConnectionsAtBottom } from './pipeline/connections'
import { disposePipelines } from './pipeline/ExecutionGraph'
import { NodeShapeUtil } from './pipeline/NodeShapeUtil'
import { PipelineUi } from './pipeline/PipelineUi'
import { PointingPort } from './pipeline/PointingPort'
import './pipeline/pipeline.css'
import { installDotGrid } from './dotGrid'
import { DesignFrameUtil } from './shapes/DesignFrame'
import { DesignEllipseTool, DesignEllipseUtil, DesignRectTool, DesignRectUtil } from './shapes/DesignShapes'
import { tasteFrame } from './taste/place'
import { HtmlShapeUtil } from './shapes/HtmlShapeUtil'
import { connectBoard } from './sync'
import type { BoardConnection } from './sync'
import { slateOverrides, slateThemes } from './theme'

import { COLOR_KEY, FilePanel, InspectorPanel, ZoomMenu } from './ui/Chrome'
import { SelectionSize, SlateSelectionOverlay } from './ui/SelectionOverlay'
import { Toolbar } from './ui/Toolbar'
import { SelectionActions } from './ui/SelectionActions'
import { ImageNoteBadges } from './ui/ImageNoteBadges'
import { Tooltips } from './ui/Tooltip'
import './ui/slate.css'

const shapeUtils = [HtmlShapeUtil, NodeShapeUtil, ConnectionShapeUtil, DesignFrameUtil, DesignRectUtil, DesignEllipseUtil]
const tools = [DesignRectTool, DesignEllipseTool]
const overlays = [SlateSelectionOverlay]
const bindingUtils = [ConnectionBindingUtil]
function CanvasOverlays() {
  return <><ImageNoteBadges /><PipelineUi /><SelectionSize /><SelectionActions /></>
}

const components: TLComponents = {
  Toolbar, MenuPanel: FilePanel, SharePanel: InspectorPanel, ZoomMenu,
  NavigationPanel: null, StylePanel: null, HelpMenu: null, HelperButtons: null,
  InFrontOfTheCanvas: CanvasOverlays,
}

function shapeVisibility(shape: TLShape) {
  return shape.meta.hidden === true ? 'hidden' : 'inherit'
}

/** `?capture=1`: read-only, no UI, no agent bridge – used by `slate shot --real`. */
export const isCapture = new URLSearchParams(location.search).has('capture')
/**
 * `?agent=1`: headless tab of the Slate MCP server – full editor and bridge, no UI, no saved
 * camera; the bridge prefers any user tab over it.
 */
export const isAgentTab = !isCapture && new URLSearchParams(location.search).has('agent')
/** Identifies this page load on the agent bridge. */
const tabId = crypto.randomUUID()
/** Capture and agent tabs render the canvas only. */
const bare = isCapture || isAgentTab

declare global {
  interface Window {
    slate?: { editor: Editor; board: string; tab: string; agent: boolean }
  }
}

interface BoardCanvasProps {
  board: string
  onConnect: (connection: BoardConnection | null) => void
}

export function BoardCanvas({ board, onConnect }: BoardCanvasProps) {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const assets = useMemo(() => boardAssets(board, isCapture), [board])
  useEffect(() => {
    if (!ready || bare || !window.slate) return
    const { editor } = window.slate
    editor.focus()
    const url = new URL(location.href)
    const slug = url.searchParams.get('taste')
    if (slug) {
      const frame = tasteFrame(editor, slug)
      if (frame) editor.select(frame.id).zoomToSelection()
      url.searchParams.delete('taste')
      history.replaceState(null, '', url)
    }
  }, [ready])

  const onMount = useCallback((editor: Editor) => {
    editor.getStateDescendant('select')?.addChild(PointingPort)
    const stopOrdering = keepConnectionsAtBottom(editor)
    const stopAreas = installAreaAdoption(editor)
    const stopGrid = bare ? undefined : installDotGrid(editor)
    let colorScheme: 'dark' | 'light' = 'dark'
    try { if (localStorage.getItem(COLOR_KEY) === 'light') colorScheme = 'light' } catch { /* Storage may be disabled. */ }
    editor.user.updateUserPreferences({ colorScheme, isSnapMode: true })
    editor.setStyleForNextShapes(DefaultDashStyle, 'solid')
    editor.setStyleForNextShapes(DefaultFillStyle, 'none')
    const debug = { editor, board, tab: tabId, agent: isAgentTab }
    window.slate = debug
    const connection = connectBoard(editor, board, () => setReady(true), setError, isCapture ? 'capture' : isAgentTab ? 'agent' : 'user')
    onConnect(connection)
    if (isCapture) editor.updateInstanceState({ isReadonly: true })
    const stopBridge = isCapture ? () => {} : installBridge(editor, board, connection.flush, { tab: tabId, agent: isAgentTab })
    return () => {
      disposePipelines(editor)
      stopOrdering()
      stopAreas()
      stopGrid?.()
      stopBridge()
      connection.dispose()
      if (window.slate === debug) delete window.slate
      onConnect(null)
    }
  }, [board, onConnect])

  return (
    <>
      <div className={isCapture ? "canvas slate-capture" : "canvas"} inert={!ready}>
        <PipelineBoardContext.Provider value={board}>
          <Tldraw
            assets={assets}
            assetUrls={assetUrls}
            shapeUtils={shapeUtils}
            bindingUtils={bindingUtils}
            components={bare ? undefined : components}
            tools={tools}
            overlayUtils={bare ? undefined : overlays}
            getShapeVisibility={shapeVisibility}
            colorScheme="dark"
            locale="de"
            autoFocus={!bare}
            themes={slateThemes}
            overrides={slateOverrides}
            hideUi={bare}
            onMount={onMount}
          />
        </PipelineBoardContext.Provider>
      </div>
      {!bare && <Tooltips />}
      {!bare && !ready && !error && <div className="canvas-notice" role="status">Board wird geladen …</div>}
      {!bare && error && <div className="canvas-notice" role="alert">{error}</div>}
    </>
  )
}
