import { Fragment, type ReactNode } from 'react'

/**
 * Small Markdown renderer for agent replies. It builds React elements only (no HTML strings),
 * so nothing in a message can inject markup or scripts. Covers what T3 agents write: paragraphs,
 * headings, lists, quotes, code fences, tables, inline code, bold/italic and links.
 */

type Block =
  | { type: 'code'; lang: string; text: string }
  | { type: 'heading'; level: number; text: string }
  | { type: 'list'; ordered: boolean; items: { text: string; depth: number }[] }
  | { type: 'quote'; text: string }
  | { type: 'table'; rows: string[][] }
  | { type: 'rule' }
  | { type: 'paragraph'; text: string }

const FENCE = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)/
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/
const LIST = /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/
const QUOTE = /^\s{0,3}>\s?(.*)$/
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim())
const startsBlock = (line: string, next = '') =>
  FENCE.test(line) || HEADING.test(line) || RULE.test(line) || LIST.test(line) || QUOTE.test(line) ||
  (line.trim().startsWith('|') && TABLE_SEPARATOR.test(next))

export function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const fence = line.match(FENCE)
    if (fence) {
      const body: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++])
      i++
      blocks.push({ type: 'code', lang: fence[2], text: body.join('\n') })
      continue
    }
    if (!line.trim()) { i++; continue }
    const heading = line.match(HEADING)
    if (heading) { blocks.push({ type: 'heading', level: heading[1].length, text: heading[2] }); i++; continue }
    if (RULE.test(line)) { blocks.push({ type: 'rule' }); i++; continue }
    if (line.trim().startsWith('|') && TABLE_SEPARATOR.test(lines[i + 1] ?? '')) {
      const rows = [cells(line)]
      i += 2
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(cells(lines[i++]))
      blocks.push({ type: 'table', rows })
      continue
    }
    if (LIST.test(line)) {
      const ordered = /^\s*\d/.test(line)
      const items: { text: string; depth: number }[] = []
      while (i < lines.length) {
        const item = lines[i].match(LIST)
        if (item) {
          items.push({ text: item[3], depth: Math.min(3, Math.floor(item[1].replace(/\t/g, '  ').length / 2)) })
        } else if (lines[i].trim() && /^\s+/.test(lines[i]) && items.length) {
          items[items.length - 1].text += ` ${lines[i].trim()}` // wrapped continuation line
        } else break
        i++
      }
      blocks.push({ type: 'list', ordered, items })
      continue
    }
    if (QUOTE.test(line)) {
      const body: string[] = []
      while (i < lines.length && QUOTE.test(lines[i])) body.push(lines[i++].match(QUOTE)![1])
      blocks.push({ type: 'quote', text: body.join('\n') })
      continue
    }
    const body = [line]
    i++
    while (i < lines.length && lines[i].trim() && !startsBlock(lines[i], lines[i + 1])) body.push(lines[i++])
    blocks.push({ type: 'paragraph', text: body.join('\n') })
  }
  return blocks
}

// code | image | link | bare URL | bold | italic (* or _, not inside words)
const INLINE = /(`+)([\s\S]+?)\1|!\[([^\]]*)\]\(([^)\s]+)[^)]*\)|\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?"'])|\*\*([^*]+?)\*\*|__([^_]+?)__|(?<![\w*])\*(?!\s)([^*\n]+?)\*(?![\w*])|(?<![\w_])_(?!\s)([^_\n]+?)_(?![\w_])/g

const isWebUrl = (href: string) => /^https?:\/\//i.test(href)

function Link({ href, children }: { href: string; children: ReactNode }) {
  // Agents link local files (/Users/…/file.ts:12); those only open in T3, so they show as plain code.
  if (!isWebUrl(href)) return <code className="slate-chat-file" title={href}>{children}</code>
  return <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>
}

export function inline(text: string, key = ''): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  let n = 0
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0
    if (index > last) out.push(text.slice(last, index))
    const k = `${key}-${n++}`
    const [, ticks, code, imageAlt, imageSrc, linkText, href, url, bold, bold2, italic, italic2] = match
    if (ticks) out.push(<code key={k}>{code.trim()}</code>)
    else if (imageSrc !== undefined) out.push(<code key={k} className="slate-chat-file" title={imageSrc}>{imageAlt || 'Bild'}</code>)
    else if (href) out.push(<Link key={k} href={href}>{inline(linkText, k)}</Link>)
    else if (url) out.push(<Link key={k} href={url}>{url}</Link>)
    else if (bold ?? bold2) out.push(<strong key={k}>{inline(bold ?? bold2, k)}</strong>)
    else if (italic ?? italic2) out.push(<em key={k}>{inline(italic ?? italic2, k)}</em>)
    last = index + match[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

function lines(text: string, key: string) {
  return text.split('\n').map((line, i) => <Fragment key={`${key}-${i}`}>{i > 0 && <br />}{inline(line, `${key}-${i}`)}</Fragment>)
}

export function Markdown({ source }: { source: string }) {
  return <>{parseBlocks(source).map((block, i) => {
    const key = String(i)
    switch (block.type) {
      case 'code':
        return <pre key={key}><code data-lang={block.lang || undefined}>{block.text}</code></pre>
      case 'heading':
        return <p key={key} className="slate-chat-heading" data-level={block.level}>{inline(block.text, key)}</p>
      case 'rule':
        return <hr key={key} />
      case 'quote':
        return <blockquote key={key}>{lines(block.text, key)}</blockquote>
      case 'table':
        return <div key={key} className="slate-chat-table"><table>
          <thead><tr>{block.rows[0].map((cell, c) => <th key={c}>{inline(cell, `${key}-h${c}`)}</th>)}</tr></thead>
          <tbody>{block.rows.slice(1).map((row, r) => <tr key={r}>{row.map((cell, c) =>
            <td key={c}>{inline(cell, `${key}-${r}-${c}`)}</td>)}</tr>)}</tbody>
        </table></div>
      case 'list': {
        const Tag = block.ordered ? 'ol' : 'ul'
        return <Tag key={key}>{block.items.map((item, j) =>
          <li key={j} style={item.depth ? { marginLeft: item.depth * 14 } : undefined}>{inline(item.text, `${key}-${j}`)}</li>)}</Tag>
      }
      case 'paragraph':
        return <p key={key}>{lines(block.text, key)}</p>
    }
  })}</>
}
