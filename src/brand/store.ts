import { atom, useValue, type Editor } from 'tldraw'
import { BRAND_CHANGED, DEFAULT_BRAND_KIT, emptyBrandKit, isBrandKitName, type BrandKit } from '../../shared/brand'

type Entry = { kit: BrandKit; revision: string | null; error?: string }

const kits = atom<Record<string, Entry | undefined>>('slate brand kits', {})
const loading = new Map<string, Promise<BrandKit>>()

async function fetchKit(name: string): Promise<Entry> {
  const response = await fetch(`/api/brands/${name}`)
  const body = await response.json()
  if (!response.ok) throw new Error(body.error ?? `Marken-Kit konnte nicht geladen werden (${response.status}).`)
  return { kit: body, revision: response.headers.get('ETag') }
}

export function loadBrandKit(name: string, force = false): Promise<BrandKit> {
  const cached = kits.get()[name]
  if (cached && !force) return Promise.resolve(cached.kit)
  let pending = loading.get(name)
  if (!pending) {
    pending = fetchKit(name).then((entry) => {
      kits.set({ ...kits.get(), [name]: entry })
      return entry.kit
    }, (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      kits.set({ ...kits.get(), [name]: { kit: kits.get()[name]?.kit ?? emptyBrandKit(), revision: null, error: message } })
      throw error
    }).finally(() => loading.delete(name))
    loading.set(name, pending)
  }
  return pending
}

import.meta.hot?.on(BRAND_CHANGED, ({ name }: { name: string }) => {
  if (kits.get()[name]) void loadBrandKit(name, true).catch(() => {})
})

/** Applies `change` to the latest saved kit; retries when someone else (an agent) saved in between. */
export async function updateBrandKit(name: string, change: (kit: BrandKit) => BrandKit) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const entry = kits.get()[name] ?? await fetchKit(name)
    const next = change(structuredClone(entry.kit))
    const response = await fetch(`/api/brands/${name}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...(entry.revision ? { 'If-Match': entry.revision } : { 'If-None-Match': '*' }) },
      body: JSON.stringify(next),
    })
    if (response.status === 412) {
      kits.set({ ...kits.get(), [name]: await fetchKit(name) })
      continue
    }
    const body = await response.json()
    if (!response.ok) throw new Error(body.error ?? `Marken-Kit konnte nicht gespeichert werden (${response.status}).`)
    kits.set({ ...kits.get(), [name]: { kit: body, revision: response.headers.get('ETag') } })
    return body as BrandKit
  }
  throw new Error('Das Marken-Kit wurde gleichzeitig geändert. Bitte erneut versuchen.')
}

/** The kit a board uses: document meta `brandKit`, else the default kit. */
export function boardKitName(editor: Editor) {
  const name = editor.getDocumentSettings().meta.brandKit
  return typeof name === 'string' && isBrandKitName(name) ? name : DEFAULT_BRAND_KIT
}

/** Synchronous access to the cached kit (triggers a background load if missing). */
export function getCachedBrandKit(name: string): BrandKit | undefined {
  const entry = kits.get()[name]
  if (!entry && !loading.has(name)) void loadBrandKit(name).catch(() => {})
  return entry?.kit
}

export function useBrandKit(editor: Editor) {
  const name = useValue('slate brand kit name', () => boardKitName(editor), [editor])
  const entry = useValue('slate brand kit', () => kits.get()[name], [name])
  if (!entry && !loading.has(name)) void loadBrandKit(name).catch(() => {})
  return { name, kit: entry?.kit, error: entry?.error }
}
