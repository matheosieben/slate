/**
 * Bullet and numbered list helpers for the notepad (`src/notes`):
 * - Parses plain text (`- `, `* `, `• `, `1. `) into renderable blocks with hanging indents.
 * - Provides smart textarea editing: typing `- ` at line start turns into `• `, Enter continues
 *   or exits lists, Backspace removes an empty bullet, Tab / Shift+Tab indents sub-bullets.
 */

export type BulletItem = { text: string; indent: number; end: number }
export type OrderedItem = { num: string; text: string; indent: number; end: number }
export type NoteBlock =
  | { kind: 'bullets'; items: BulletItem[] }
  | { kind: 'ordered'; items: OrderedItem[] }
  | { kind: 'line'; text: string; end: number }
  | { kind: 'blank'; end: number }

const BULLET_LINE = /^([ \t]*)([-*•])([ \t]+)(.*)$/
const ORDERED_LINE = /^([ \t]*)(\d+)([.)])([ \t]+)(.*)$/
const BULLET_PREFIX = /^([ \t]*)([-*•])([ \t]+)$/
const TYPED_BULLET = /^([ \t]*)[-*] $/

function indentLevel(whitespace: string) {
  const spaces = whitespace.replace(/\t/g, '  ').length
  return Math.min(3, Math.floor(spaces / 2))
}

/** Splits note text into paragraphs, blank lines, bullet lists and numbered lists. */
export function parseNoteBlocks(text: string): NoteBlock[] {
  const blocks: NoteBlock[] = []
  const lines = text.split('\n')
  let offset = 0
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const end = offset + line.length
    offset = end + 1

    const bullet = BULLET_LINE.exec(line)
    if (bullet) {
      const item: BulletItem = { indent: indentLevel(bullet[1]), text: bullet[4], end }
      const prev = blocks[blocks.length - 1]
      if (prev?.kind === 'bullets') prev.items.push(item)
      else blocks.push({ kind: 'bullets', items: [item] })
      continue
    }

    const ordered = ORDERED_LINE.exec(line)
    if (ordered) {
      const item: OrderedItem = { indent: indentLevel(ordered[1]), num: `${ordered[2]}${ordered[3]}`, text: ordered[5], end }
      const prev = blocks[blocks.length - 1]
      if (prev?.kind === 'ordered') prev.items.push(item)
      else blocks.push({ kind: 'ordered', items: [item] })
      continue
    }

    if (!line.trim()) {
      blocks.push({ kind: 'blank', end })
    } else {
      blocks.push({ kind: 'line', text: line, end })
    }
  }
  return blocks
}

export type TextEdit = { value: string; caret: number }

/** Converts `- ` or `* ` typed at the start of a line into `• `. */
export function autoBulletOnChange(prev: string, next: string, caret: number): TextEdit | null {
  if (next.length !== prev.length + 1 || next[caret - 1] !== ' ') return null
  const lineStart = next.lastIndexOf('\n', caret - 1) + 1
  const before = next.slice(lineStart, caret)
  const match = TYPED_BULLET.exec(before)
  if (!match) return null
  const replacement = `${match[1]}• `
  return {
    value: next.slice(0, lineStart) + replacement + next.slice(caret),
    caret: lineStart + replacement.length,
  }
}

/** Handles Enter, Backspace and Tab / Shift+Tab for bullet and numbered lists inside a textarea. */
export function handleListKey(
  key: string,
  modifiers: { shift: boolean; ctrl: boolean; meta: boolean; alt: boolean },
  value: string,
  start: number,
  end: number,
): TextEdit | null {
  if (modifiers.ctrl || modifiers.meta || modifiers.alt) return null
  if (start !== end) return null

  const lineStart = value.lastIndexOf('\n', start - 1) + 1
  const lineEndIndex = value.indexOf('\n', start)
  const lineEnd = lineEndIndex === -1 ? value.length : lineEndIndex
  const line = value.slice(lineStart, lineEnd)
  const beforeCaret = value.slice(lineStart, start)
  const afterCaret = value.slice(start, lineEnd)

  if (key === 'Enter' && !modifiers.shift) {
    const bullet = BULLET_LINE.exec(line)
    if (bullet) {
      const [indent, , , content] = [bullet[1], bullet[2], bullet[3], bullet[4]]
      // Empty bullet item: outdent if nested, otherwise exit the list.
      if (!content.trim() && !afterCaret.trim()) {
        if (indent.length >= 2) {
          const nextIndent = indent.slice(2)
          const replacement = `${nextIndent}• `
          return {
            value: value.slice(0, lineStart) + replacement + value.slice(lineEnd),
            caret: lineStart + replacement.length,
          }
        }
        return {
          value: value.slice(0, lineStart) + value.slice(lineEnd),
          caret: lineStart,
        }
      }
      // Don't duplicate a bullet if caret is before the marker itself.
      if (beforeCaret.length < bullet[1].length + bullet[2].length + bullet[3].length) return null
      const insert = `\n${indent}• `
      return {
        value: value.slice(0, start) + insert + value.slice(end),
        caret: start + insert.length,
      }
    }

    const ordered = ORDERED_LINE.exec(line)
    if (ordered) {
      const [, indent, digits, punct, , content] = ordered
      if (!content.trim() && !afterCaret.trim()) {
        return {
          value: value.slice(0, lineStart) + value.slice(lineEnd),
          caret: lineStart,
        }
      }
      const prefixLen = indent.length + digits.length + punct.length + ordered[4].length
      if (beforeCaret.length < prefixLen) return null
      const insert = `\n${indent}${Number(digits) + 1}${punct} `
      return {
        value: value.slice(0, start) + insert + value.slice(end),
        caret: start + insert.length,
      }
    }
  }

  if (key === 'Backspace' && !modifiers.shift) {
    const prefix = BULLET_PREFIX.exec(beforeCaret)
    if (prefix) {
      const indent = prefix[1]
      if (indent.length >= 2) {
        const nextIndent = indent.slice(2)
        const replacement = `${nextIndent}• `
        return {
          value: value.slice(0, lineStart) + replacement + value.slice(start),
          caret: lineStart + replacement.length,
        }
      }
      return {
        value: value.slice(0, lineStart) + value.slice(start),
        caret: lineStart,
      }
    }
  }

  if (key === 'Tab') {
    const isList = BULLET_LINE.test(line) || ORDERED_LINE.test(line)
    if (!isList) return null
    if (modifiers.shift) {
      const removed = line.startsWith('  ') ? 2 : line.startsWith('\t') || line.startsWith(' ') ? 1 : 0
      if (!removed) return { value, caret: start }
      return {
        value: value.slice(0, lineStart) + line.slice(removed) + value.slice(lineEnd),
        caret: Math.max(lineStart, start - removed),
      }
    }
    const leadingSpaces = (/^[ \t]*/.exec(line)?.[0] ?? '').replace(/\t/g, '  ').length
    if (leadingSpaces >= 6) return { value, caret: start }
    return {
      value: value.slice(0, lineStart) + '  ' + line + value.slice(lineEnd),
      caret: start + 2,
    }
  }

  return null
}
