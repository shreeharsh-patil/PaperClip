export type DiffLine = { sign: ' ' | '-' | '+'; text: string }
const MAX_CELLS = 16_000_000

/** Line diff from the longest common subsequence, so one inserted line does not mark the rest as changed. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split(/\r\n?|\n/), b = after.split(/\r\n?|\n/)
  let start = 0, endA = a.length, endB = b.length
  while (start < endA && start < endB && a[start] === b[start]) start++
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
  const rows = endA - start, cols = endB - start
  if ((rows + 1) * (cols + 1) > MAX_CELLS) throw new Error('These texts differ in too many lines to compare here. Compare smaller sections.')
  const width = cols + 1, lcs = new Uint32Array((rows + 1) * width)
  for (let i = rows - 1; i >= 0; i--) for (let j = cols - 1; j >= 0; j--) {
    lcs[i * width + j] = a[start + i] === b[start + j] ? lcs[(i + 1) * width + j + 1] + 1 : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1])
  }
  const lines: DiffLine[] = a.slice(0, start).map(text => ({ sign: ' ', text }))
  let i = 0, j = 0
  while (i < rows || j < cols) {
    if (i < rows && j < cols && a[start + i] === b[start + j]) { lines.push({ sign: ' ', text: a[start + i] }); i++; j++ }
    else if (i < rows && (j === cols || lcs[(i + 1) * width + j] >= lcs[i * width + j + 1])) lines.push({ sign: '-', text: a[start + i++] })
    else lines.push({ sign: '+', text: b[start + j++] })
  }
  for (const text of a.slice(endA)) lines.push({ sign: ' ', text })
  return lines
}
