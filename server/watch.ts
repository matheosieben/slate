import { watch } from 'node:fs'
import { boardFromFile } from './boards.ts'

export function watchBoards(
  directory: string,
  externalRevision: (name: string) => Promise<string | null | undefined>,
  notify: (name: string) => void,
  onError: (error: unknown) => void,
) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const observed = new Map<string, string | null>()
  const watcher = watch(directory, { persistent: false }, (_event, file) => {
    const name = file && boardFromFile(file)
    if (!name) return

    clearTimeout(timers.get(name))
    timers.set(name, setTimeout(async () => {
      timers.delete(name)
      try {
        const revision = await externalRevision(name)
        if (revision === undefined) {
          observed.delete(name)
          return
        }
        if (revision === observed.get(name)) return
        observed.set(name, revision)
        notify(name)
      } catch (error) {
        onError(error)
      }
    }, 75))
  })

  watcher.on('error', onError)

  return () => {
    watcher.close()
    for (const timer of timers.values()) clearTimeout(timer)
  }
}
