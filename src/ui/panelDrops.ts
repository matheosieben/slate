import type { Editor } from 'tldraw'

type Redispatched = DragEvent & { isSpecialRedispatchedEvent?: boolean }

const PANELS = '.slate-file-stack, .slate-inspector-stack'

/**
 * tldraw (useDocumentEvents) catches drag events outside its canvas on its container, stops them
 * and sends a copy to the canvas – so React drag handlers in Slate's panels (layer rows → frames,
 * …) never fire. Events inside the panels are marked as already re-sent, which tldraw skips; a file
 * dropped there that nothing takes still must not open in the tab.
 */
export function installPanelDrops(editor: Editor) {
  const container = editor.getContainer()
  const mark = (event: DragEvent) => {
    if (event.target instanceof Element && event.target.closest(PANELS)) (event as Redispatched).isSpecialRedispatchedEvent = true
  }
  const guard = (event: DragEvent) => {
    if ((event as Redispatched).isSpecialRedispatchedEvent && event.dataTransfer?.types.includes('Files')) event.preventDefault()
  }
  container.addEventListener('dragover', mark, true)
  container.addEventListener('drop', mark, true)
  window.addEventListener('dragover', guard)
  window.addEventListener('drop', guard)
  return () => {
    container.removeEventListener('dragover', mark, true)
    container.removeEventListener('drop', mark, true)
    window.removeEventListener('dragover', guard)
    window.removeEventListener('drop', guard)
  }
}
