import { useState } from 'react'
import { useEditor, useValue } from 'tldraw'
import { downloadExport, exportDesign, exportFormats, exportScales, type ExportFormat, type ExportScale } from '../export'
import { useBoardUi } from './boardContext'
import { SelectControl } from './Fields'
import { Icon } from './Icon'

export function ExportSection() {
  const editor = useEditor()
  const { board } = useBoardUi()
  const hasSelection = useValue('slate export selection', () => editor.getSelectedShapeIds().length > 0, [editor])
  const hasShapes = useValue('slate export available', () =>
    editor.getCurrentPageShapesSorted().some((shape) => !editor.isShapeHidden(shape)), [editor])
  const [format, setFormat] = useState<ExportFormat>('png')
  const [scale, setScale] = useState<ExportScale>(1)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string }>()

  async function run() {
    setBusy(true)
    setResult(undefined)
    try {
      const ids = editor.getSelectedShapeIds()
      const targets = ids.length ? ids : editor.getSortedChildIdsForParent(editor.getCurrentPageId())
      const { blob, filename, path } = await exportDesign(editor, board, [...targets], format, scale)
      downloadExport(blob, filename)
      setResult({ ok: true, message: `Gespeichert in ${path}` })
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : 'Export fehlgeschlagen.' })
    } finally {
      setBusy(false)
    }
  }

  return <section className="slate-section" data-slate-export>
    <h3>Export</h3>
    <div className="slate-fields">
      <SelectControl label="Exportformat" value={format} onChange={(raw) => {
        const next = exportFormats.find((value) => value === raw)
        if (next) setFormat(next)
      }}>
        {exportFormats.map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}
      </SelectControl>
      <SelectControl label="Exportgröße" value={scale} onChange={(raw) => {
        const next = exportScales.find((value) => value === Number(raw))
        if (next) setScale(next)
      }}>
        {exportScales.map((value) => <option key={value} value={value}>{value}×</option>)}
      </SelectControl>
    </div>
    <button className="slate-action slate-export-button" type="button" disabled={!hasShapes || busy}
      onClick={() => void run()}><Icon name="export" />{busy ? 'Exportiere …' : hasSelection ? 'Exportieren' : 'Seite exportieren'}</button>
    {result && <p className="slate-export-result" role={result.ok ? 'status' : 'alert'}>{result.message}</p>}
  </section>
}
