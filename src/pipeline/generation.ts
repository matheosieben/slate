import { JOB_UPDATE, type GenerateJob, type GenerateRequest, type JobUpdate } from '../../shared/pipeline'

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  const body = await response.json()
  if (!response.ok) throw new Error(body.error ?? `Auftrag fehlgeschlagen (${response.status}).`)
  return body
}

export async function generateImages(
  board: string,
  input: GenerateRequest,
  signal: AbortSignal,
  onUpdate: (job: GenerateJob) => void,
) {
  signal.throwIfAborted()
  const { jobId } = await json<{ jobId: string }>(`/api/generate/${board}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  })
  const url = `/api/generate/jobs/${jobId}`

  const job = await new Promise<GenerateJob>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>
    let failures = 0
    let events = 0
    let settled = false
    const hot = import.meta.hot
    const polling = new AbortController()

    function close() {
      settled = true
      clearTimeout(timer)
      polling.abort()
      hot?.off(JOB_UPDATE, onEvent)
      signal.removeEventListener('abort', onAbort)
    }

    function consume(update: GenerateJob) {
      if (settled || signal.aborted) return
      onUpdate(update)
      if (update.status === 'queued' || update.status === 'running') return
      close()
      resolve(update)
    }

    function onEvent(update: JobUpdate) {
      if (update.jobId !== jobId) return
      events++
      consume(update)
    }

    function onAbort() {
      close()
      void json(url + '/cancel', { method: 'POST' }).catch(() => {})
      reject(signal.reason)
    }

    async function poll() {
      const lastEvent = events
      try {
        const update = await json<GenerateJob>(url, { signal: polling.signal })
        failures = 0
        if (lastEvent === events) consume(update)
      } catch (error) {
        if (!settled && ++failures >= 3) {
          close()
          void json(url + '/cancel', { method: 'POST' }).catch(() => {})
          reject(error)
        }
      } finally {
        if (!settled) timer = setTimeout(poll, 1800)
      }
    }

    if (signal.aborted) return onAbort()
    hot?.on(JOB_UPDATE, onEvent)
    signal.addEventListener('abort', onAbort, { once: true })
    void poll()
  })
  if (job.status !== 'done') throw new Error(job.error ?? 'Generierung abgebrochen.')
  return job
}
