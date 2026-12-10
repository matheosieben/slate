import { tasteUrl } from '../../shared/taste'

export async function designRequest<T>(board: string, args: Record<string, unknown>): Promise<T> {
  const response = await fetch('/api/design/' + board, {
    method: 'POST', headers: { 'x-slate-design': '1', 'content-type': 'application/json' }, body: JSON.stringify(args),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Design-Datei konnte nicht verarbeitet werden.')
  return data
}

export async function readTaste(board: string, slug: string) {
  const response = await fetch(tasteUrl(board, slug), { cache: 'no-store' })
  if (!response.ok) throw new Error(`Taste „${slug}“ konnte nicht gelesen werden.`)
  const doc = new DOMParser().parseFromString(await response.text(), 'text/html')
  const comments = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT)
  let header = ''
  while (comments.nextNode()) {
    const comment = comments.currentNode.textContent ?? ''
    if (/^\s*TASTE\s*·/im.test(comment)) { header = comment; break }
  }
  const lines = [...header.matchAll(/^\s*(Source|Feels|Rules|Swaps|Avoid):[ \t]*([\s\S]*?)(?=^\s*(?:Source|Feels|Rules|Swaps|Avoid):|(?![\s\S]))/gim)]
  const fields = Object.fromEntries(lines.map(match => [match[1].toLowerCase(), match[2].trim()]))
  const values: Record<string, string> = {}
  for (const style of doc.head.querySelectorAll('style')) {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(style.textContent ?? '')
    for (const rule of sheet.cssRules) {
      if (!(rule instanceof CSSStyleRule) || !rule.selectorText.split(',').some(s => s.trim() === ':root')) continue
      for (const name of rule.style) if (name.startsWith('--taste-')) values[name] = rule.style.getPropertyValue(name).trim()
    }
  }
  const dim = (str?: string) => Number.isFinite(Number(str)) && Number(str) > 0 ? Number(str) : null
  return {
    slug, title: header.match(/^\s*TASTE\s*·[ \t]*(.+)$/im)?.[1].trim() || doc.title.replace(/^Taste\s*·\s*/i, '') || slug,
    source: fields.source || '', feels: fields.feels || '', swaps: fields.swaps || '', avoid: fields.avoid || '',
    rules: (fields.rules || '').split(/\r?\n/).filter(line => /^\s*[-•]\s+/.test(line)).map(line => line.replace(/^\s*[-•]\s+/, '').trim()),
    values, pieces: [...doc.querySelectorAll<HTMLTemplateElement>('template[data-name]')].map(t => ({
      id: t.id, name: t.dataset.name || t.id, w: dim(t.dataset.w) ?? 640, h: dim(t.dataset.h),
      ...(/TEMPLATE EXAMPLE/i.test(t.innerHTML) ? { placeholder: true } : {}),
    })),
  }
}
export type Taste = Awaited<ReturnType<typeof readTaste>>
