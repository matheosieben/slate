import type { TLAssetStore } from 'tldraw'

export async function uploadBoardAsset(board: string, file: File, signal?: AbortSignal): Promise<{ src: string }> {
  const response = await fetch(`/api/assets/${board}`, {
    method: 'POST',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      'x-filename': encodeURIComponent(file.name),
    },
    body: file,
    signal,
  })
  if (!response.ok) throw new Error(`Upload fehlgeschlagen (${response.status})`)
  return await response.json()
}

export function boardAssets(board: string): TLAssetStore {
  return {
    upload: (_asset, file, signal) => uploadBoardAsset(board, file, signal),
    resolve: (asset) => asset.props.src,
  }
}
