import { useState, type FormEvent } from 'react'
import { useToasts } from 'tldraw'
import { libraryApi } from '../library/api'
import { useBoardUi } from '../ui/boardContext'

export function InspirationConnect({ autoFocus, onConnected, onError }: {
  autoFocus?: boolean; onConnected: () => void; onError?: (error: boolean) => void
}) {
  const { board } = useBoardUi()
  const { addToast } = useToasts()
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function add(event: FormEvent) {
    event.preventDefault()
    if (busy || !url.trim()) return
    setBusy(true)
    setError('')
    onError?.(false)
    try {
      const source = await libraryApi.connect(url.trim(), board)
      setUrl('')
      const added = source.result?.added ?? 0
      addToast({
        title: 'Pinterest-Board verbunden',
        description: source.result?.error ?? `${added} ${added === 1 ? 'Bild' : 'Bilder'} im Rahmen „${source.frame}“. Neue Pins kommen alle ${source.pollMinutes} Min. dazu.`,
        severity: source.result?.error ? 'warning' : 'success',
      })
      onConnected()
    } catch (reason) {
      onError?.(true)
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  return <>
    <form className="slate-inspiration-add" onSubmit={(event) => void add(event)}>
      <input className="slate-brand-text" aria-label="Link zu einem Pinterest-Board" placeholder="Board-Link einfügen"
        autoFocus={autoFocus} value={url} disabled={busy} spellCheck={false}
        onChange={(event) => setUrl(event.currentTarget.value)} onKeyDown={(event) => event.stopPropagation()} />
      <button type="submit" className="slate-inspiration-connect" disabled={busy || !url.trim()}>{busy ? 'Lädt …' : 'Verbinden'}</button>
    </form>
    {error && <p className="slate-brand-error" role="alert">{error}</p>}
  </>
}
