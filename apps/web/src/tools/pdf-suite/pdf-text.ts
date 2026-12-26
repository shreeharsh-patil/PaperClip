export type TextItem = { str?: string; hasEOL?: boolean; transform?: number[]; width?: number; height?: number }

/** Reading-order text. pdf.js already emits the spaces between words, so items join without adding any. */
export function pageText(items: ReadonlyArray<unknown>): string {
  return (items as TextItem[]).map(item => (item.str ?? '') + (item.hasEOL ? '\n' : '')).join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** Rebuilds rows and columns from where the text sits on the page. Wide gaps start a new column. */
export function pageRows(items: ReadonlyArray<unknown>): string[][] {
  const placed = (items as TextItem[]).filter(item => item.str?.trim() && item.transform).map(item => ({
    text: item.str!, x: item.transform![4], y: item.transform![5], width: item.width ?? 0,
    size: Math.hypot(item.transform![2], item.transform![3]) || item.height || 10,
  })).sort((a, b) => b.y - a.y || a.x - b.x)
  const lines: (typeof placed)[] = []
  for (const item of placed) {
    const line = lines.at(-1)
    if (line && Math.abs(line[0].y - item.y) < Math.max(2, item.size * .4)) line.push(item); else lines.push([item])
  }
  const cells = lines.map(line => {
    const out: { x: number; end: number; text: string }[] = []
    for (const item of line.sort((a, b) => a.x - b.x)) {
      const last = out.at(-1), gap = last ? item.x - last.end : 0
      if (last && gap < item.size * 1.1) { last.text += (gap > item.size * .15 && !/\s$/.test(last.text) ? ' ' : '') + item.text; last.end = item.x + item.width }
      else out.push({ x: item.x, end: item.x + item.width, text: item.text })
    }
    return out
  })
  // Line cells up under shared column spans so an empty cell keeps its place.
  const spans: { from: number; to: number }[] = []
  for (const line of cells) if (line.length > 1) for (const cell of line) {
    const touching = spans.filter(span => cell.x < span.to + 3 && cell.end > span.from - 3)
    const merged = { from: Math.min(cell.x, ...touching.map(span => span.from)), to: Math.max(cell.end, ...touching.map(span => span.to)) }
    for (const span of touching) spans.splice(spans.indexOf(span), 1)
    spans.push(merged)
  }
  spans.sort((a, b) => a.from - b.from)
  return cells.map(line => {
    if (line.length < 2 && !spans.some(span => line[0].x > span.from - 3 && line[0].end < span.to + 3)) return [line[0].text.trim()]
    const row: string[] = []
    for (const cell of line) {
      const index = Math.max(0, spans.findIndex(span => cell.x < span.to + 3 && cell.end > span.from - 3))
      while (row.length <= index) row.push('')
      row[index] = [row[index], cell.text.trim()].filter(Boolean).join(' ')
    }
    return row
  })
}

export const countWords = (text: string) => {
  let words = 0
  for (const part of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)) if (part.isWordLike) words++
  return words
}

export type WordChange = { kind: 'same' | 'added' | 'removed'; text: string }
export function diffWords(before: string, after: string): WordChange[] {
  const a = before.split(/\s+/).filter(Boolean), b = after.split(/\s+/).filter(Boolean)
  const out: WordChange[] = []
  const push = (kind: WordChange['kind'], words: string[]) => {
    if (!words.length) return
    const last = out.at(-1)
    if (last?.kind === kind) last.text += ` ${words.join(' ')}`; else out.push({ kind, text: words.join(' ') })
  }
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  push('same', a.slice(0, head))
  const x = a.slice(head, a.length - tail), y = b.slice(head, b.length - tail)
  if (x.length * y.length > 9_000_000) { push('removed', x); push('added', y) }
  else {
    const width = y.length + 1
    const table = new Uint16Array((x.length + 1) * width)
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) table[i * width + j] = x[i] === y[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1])
    let i = 0, j = 0
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { push('same', [x[i]]); i++; j++ }
      else if (i < x.length && (j === y.length || table[(i + 1) * width + j] >= table[i * width + j + 1])) push('removed', [x[i++]])
      else push('added', [y[j++]])
    }
  }
  push('same', a.slice(a.length - tail))
  return out
}
